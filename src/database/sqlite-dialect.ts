import {
  CompiledQuery,
  createQueryId,
  type DatabaseConnection,
  type Dialect,
  type Driver,
  type QueryCompiler,
  type QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
  sql,
} from 'kysely';

import type { DatabaseTimeouts } from '../config/index.ts';
import { busy, type SqliteAnswer, type SqliteRequest } from './sqlite-file.ts';
import { SqliteThread } from './sqlite-thread.ts';

/** The requests that wait for the only connection, each one for a time. */
class Turns {
  readonly #waiting = new Set<() => void>();
  readonly #seconds: number;
  #isTaken = false;

  constructor(seconds: number) {
    this.#seconds = seconds;
  }

  take(): Promise<void> {
    if (this.#isTaken) {
      return this.#wait();
    }

    this.#isTaken = true;

    return Promise.resolve();
  }

  give(): void {
    const [next] = this.#waiting;

    this.#isTaken = next !== undefined;
    next?.();
  }

  #wait(): Promise<void> {
    const { promise, resolve, reject } = Promise.withResolvers<undefined>();
    const start = (): void => {
      clearTimeout(late);
      this.#waiting.delete(start);
      resolve(undefined);
    };
    const late = setTimeout(() => {
      this.#waiting.delete(start);
      reject(Object.assign(new Error('The database was not free in time.'), { errcode: busy }));
    }, this.#seconds * 1000);

    this.#waiting.add(start);

    return promise;
  }
}

/** The connection to a file, which a thread runs. */
class ThreadConnection implements DatabaseConnection {
  readonly thread: SqliteThread;
  #hasBegun = false;

  constructor(path: string) {
    this.thread = new SqliteThread(path);
  }

  // A transaction that SQLite has ended by itself would leave each query that follows on its own, stored at once.
  async #ask(request: SqliteRequest): Promise<SqliteAnswer> {
    if (this.#hasBegun && !this.thread.isInTransaction) {
      throw new Error('SQLite ended the transaction: nothing of it is stored.');
    }

    return this.thread.ask(request);
  }

  async executeQuery<R>({ sql: text, parameters }: CompiledQuery): Promise<QueryResult<R>> {
    const { rows, changes, lastId } = await this.#ask({ action: 'run', text, parameters });

    return {
      rows: rows as R[],
      ...(changes !== undefined && { numAffectedRows: BigInt(changes) }),
      ...(lastId !== undefined && { insertId: BigInt(lastId) }),
    };
  }

  async *streamQuery<R>({ sql: text, parameters }: CompiledQuery, size: number): AsyncIterableIterator<QueryResult<R>> {
    await this.#ask({ action: 'open', text, parameters });

    try {
      for (let rows = await this.#next<R>(size); rows.length > 0; rows = await this.#next<R>(size)) {
        yield { rows };
      }
    } finally {
      await this.thread.ask({ action: 'end' });
    }
  }

  async #next<R>(size: number): Promise<R[]> {
    const { rows } = await this.#ask({ action: 'next', parameters: [size] });

    return rows as R[];
  }

  async begin(): Promise<void> {
    await this.executeQuery(CompiledQuery.raw('begin'));
    this.#hasBegun = true;
  }

  async commit(): Promise<void> {
    await this.executeQuery(CompiledQuery.raw('commit'));
    this.#hasBegun = false;
  }

  async rollBack(): Promise<void> {
    this.#hasBegun = false;

    if (this.thread.isInTransaction) {
      await this.executeQuery(CompiledQuery.raw('rollback'));
    }
  }
}

type Compile = QueryCompiler['compileQuery'];

/** The driver of a file: one connection, that each request has in turn, and a new one once its thread stopped. */
class SqliteDriver implements Driver {
  readonly #file: SqliteDialectFile;
  readonly #turns: Turns;

  constructor(file: SqliteDialectFile, { acquire }: DatabaseTimeouts) {
    this.#file = file;
    this.#turns = new Turns(acquire);
  }

  init(): Promise<void> {
    return Promise.resolve();
  }

  async acquireConnection(): Promise<ThreadConnection> {
    await this.#turns.take();

    return this.#file.connection();
  }

  releaseConnection(): Promise<void> {
    this.#turns.give();

    return Promise.resolve();
  }

  beginTransaction(connection: ThreadConnection): Promise<void> {
    return connection.begin();
  }

  commitTransaction(connection: ThreadConnection): Promise<void> {
    return connection.commit();
  }

  rollbackTransaction(connection: ThreadConnection): Promise<void> {
    return connection.rollBack();
  }

  async savepoint(connection: ThreadConnection, name: string, compile: Compile): Promise<void> {
    await connection.executeQuery(compile(sql`savepoint ${sql.id(name)}`.toOperationNode(), createQueryId()));
  }

  async rollbackToSavepoint(connection: ThreadConnection, name: string, compile: Compile): Promise<void> {
    await connection.executeQuery(compile(sql`rollback to ${sql.id(name)}`.toOperationNode(), createQueryId()));
  }

  async releaseSavepoint(connection: ThreadConnection, name: string, compile: Compile): Promise<void> {
    await connection.executeQuery(compile(sql`release ${sql.id(name)}`.toOperationNode(), createQueryId()));
  }

  destroy(): Promise<void> {
    return this.#file.close();
  }
}

// The driver makes the requests wait in turn, for a time: Kysely would make them wait without end.
class InTurnAdapter extends SqliteAdapter {
  override get supportsMultipleConnections(): boolean {
    return true;
  }
}

/** A file of SQLite, or `:memory:`, whose thread starts with the first query. */
export class SqliteDialectFile {
  readonly #path: string;
  #connection: ThreadConnection | undefined;

  constructor(path: string) {
    this.#path = path;
  }

  connection(): ThreadConnection {
    if (this.#connection === undefined || this.#connection.thread.isStopped) {
      this.#connection = new ThreadConnection(this.#path);
    }

    return this.#connection;
  }

  async close(): Promise<void> {
    await this.#connection?.thread.close();
  }

  dialect(timeouts: DatabaseTimeouts): Dialect {
    return {
      createDriver: () => new SqliteDriver(this, timeouts),
      createQueryCompiler: () => new SqliteQueryCompiler(),
      createAdapter: () => new InTurnAdapter(),
      createIntrospector: (queries) => new SqliteIntrospector(queries),
    };
  }
}
