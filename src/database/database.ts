import { AsyncLocalStorage } from 'node:async_hooks';

import {
  type InsertQueryBuilder,
  type InsertResult,
  Kysely,
  type Selectable,
  type SelectQueryBuilder,
  sql,
} from 'kysely';

import type { DatabaseTimeouts } from '../config/index.ts';
import { ServerAccess } from './access.ts';
import { confirmedDialect, type Execute } from './confirmation.ts';
import {
  type Access,
  type Connection,
  type DatabaseDriver,
  type Insertion,
  type Outage,
  type Queries,
  type RowId,
  upsertOnConflict,
} from './driver.ts';
import type { ConflictError } from './errors.ts';
import { deleteExpiredRows } from './expired.ts';
import { Failures, type Origin } from './failures.ts';
import { lend, type LentWork, withLoan } from './loan.ts';
import { applyMigrations, type Migration, migrationsFolder, readMigrations, type Target } from './migrations.ts';
import { type Page, type PageRequest, readPage } from './page.ts';
import { Replica } from './replica.ts';
import { heldRow, insertedId } from './rows.ts';
import { sqlite } from './sqlite.ts';

function driverOf(url: string, drivers: readonly DatabaseDriver[]): DatabaseDriver {
  const [scheme = ''] = url.split(':', 1);
  const driver = [sqlite, ...drivers].find(({ schemes }) => schemes.includes(scheme));

  // The URL may hold a password: the error shows its scheme only.
  if (driver === undefined) {
    throw new TypeError(
      `No driver opens a DATABASE_URL in ${scheme}: give one to the App, as new App(config, [postgres]).`,
    );
  }

  return driver;
}

async function eraseWith({ driver, queries, connection }: Target): Promise<void> {
  if (driver.eraser === undefined) {
    throw new TypeError(`The driver of ${driver.name} has no eraser: the database cannot be erased.`);
  }

  const { rows } = await sql.raw<{ script: string }>(driver.eraser).execute(queries);

  await connection.runScript(queries, String(rows[0]?.script));
}

/** The most connections that the process keeps open, and how long a request waits for one and for its queries. */
export interface DatabaseOptions {
  readonly maxConnections?: number;
  readonly timeouts?: DatabaseTimeouts;
  /** The `DATABASE_READ_URL` of a replica, if any: it has as many connections, and as much time. */
  readonly readUrl?: string | undefined;
  /** Hears that the database stops, or starts again, to take writes. */
  readonly onAccess?: (access: Access) => void;
}

/** What the tables read and write: a database, or its replica. */
export interface Source {
  readonly driver: DatabaseDriver;
  readonly queries: Queries;
  readonly transaction: <R>(work: () => Promise<R>) => Promise<R>;
  /** Reads one page of the rows of a query, and counts them all. */
  readonly page: <DB, TB extends keyof DB, O>(
    rows: SelectQueryBuilder<DB, TB, O>,
    request: PageRequest,
  ) => Promise<Page<O>>;
  /** What only reads it. */
  readonly replica: Source;
}

/** The SQL database of an API, at its `DATABASE_URL`. It connects with its first query. */
export class Database implements Source {
  readonly driver: DatabaseDriver;
  /** Reads on the replica, or on the database itself without one: `app.storage.replica` gives its tables. */
  readonly replica: Replica;
  readonly #url: string;
  readonly #connection: Connection;
  readonly #queries: Queries;
  readonly #expiring = new Set<string>();
  readonly #access: ServerAccess;
  readonly #failures: Failures;
  // Followed by each `await` of the work: a table that was made before the transaction then writes in it.
  readonly #transaction = new AsyncLocalStorage<Queries>();

  /** Opens a URL with SQLite, included and which has one connection, or with one of the drivers given. */
  constructor(url: string, drivers: readonly DatabaseDriver[] = [], options: number | DatabaseOptions = {}) {
    const settings = typeof options === 'number' ? { maxConnections: options } : options;

    this.#url = url;
    this.driver = driverOf(url, drivers);
    this.#failures = new Failures(this.driver);
    this.#connection = this.driver.open(url, settings.maxConnections, settings.timeouts);
    this.#access = new ServerAccess(this.driver, this.#connection, settings.onAccess);

    const listener = {
      hear: this.#failures.hearFrom('primary'),
      confirm: this.#confirm.bind(this),
      translate: this.conflictOf.bind(this),
    };

    this.#queries = new Kysely({ dialect: confirmedDialect(this.#connection.dialect, listener) });
    this.replica = new Replica(this, settings, this.#failures.hearFrom('replica'));
  }

  /**
   * Its queries, by Kysely: `queries.$extendTables<{ users: User }>()` types them. Inside `transaction`, they are part
   * of it.
   */
  get queries(): Queries {
    return this.#transaction.getStore() ?? this.#queries;
  }

  /**
   * Runs the queries of `work` together, or none of them when it throws. Await each one: a query that is still waiting
   * at the end is refused. A transaction inside another one is a part of it.
   */
  transaction<R>(work: () => Promise<R>): Promise<R> {
    return this.#transaction.getStore()
      ? work()
      : withLoan(this.#connection, work, (held) =>
          this.#queries.transaction().execute((transaction) => this.#transaction.run(transaction, held)),
        );
  }

  /**
   * Lends an ORM the connection of the transaction that is open, the one of `pg` or `mysql2`, for as long as `work`
   * lasts: `database.connection((client: PoolClient) => drizzle({ client }).insert(users).values(user))`. It throws
   * without a transaction, and on SQLite.
   */
  connection<C extends object, R>(work: LentWork<C, R>): Promise<R> {
    return lend(work, { lender: this.#connection, driver: this.driver, hear: this.#failures.hearFrom('primary') });
  }

  /**
   * Reads one page of the rows of a query, and counts them all: `database.page(users.orderBy('name').orderBy('id'),
   * page)`. End the order with a unique column, so that pages never overlap. On a large table, filter and sort by
   * columns that have an index.
   */
  page<DB, TB extends keyof DB, O>(rows: SelectQueryBuilder<DB, TB, O>, request: PageRequest): Promise<Page<O>> {
    return readPage(this.queries, rows, request);
  }

  /**
   * Stores one row, and gives the id that its table numbered it with, on MySQL too, which has no `RETURNING`:
   * `database.insertedId(tables.insertInto('users').values(user))`.
   */
  insertedId<DB, TB extends keyof DB>(insertion: InsertQueryBuilder<DB, TB, InsertResult>): Promise<number> {
    return insertedId(this.queries, insertion);
  }

  /**
   * Holds a row until the transaction ends, and gives it as it is stored: of two requests at once, the second gets what
   * the first one wrote. `tables` are the queries of the transaction, with the types of the tables:
   * `found(await database.hold(tables, 'users', id))`.
   */
  hold<DB, T extends keyof DB & string>(
    tables: Kysely<DB>,
    table: T,
    id: RowId,
  ): Promise<Selectable<DB[T]> | undefined> {
    return heldRow({ driver: this.driver, tables, table }, id);
  }

  /**
   * Makes an insertion change these columns of the row that already has its `id`, or leave that row alone when there is
   * none to change: `database.upsert(queries.insertInto('sessions').values(row), row)`.
   */
  upsert(insertion: Insertion, update: Readonly<Record<string, unknown>>): Insertion {
    const { upsert = upsertOnConflict } = this.driver;

    return upsert(insertion, update);
  }

  /**
   * Has `deleteExpired` delete the rows of a table whose time is over, and `checkTables` read it: its `id` names a row,
   * and its `expires_at` is in seconds since 1970.
   */
  expires(table: string): void {
    this.#expiring.add(table);
  }

  /** Deletes the rows whose time is over, in the tables that `expires` names. */
  async deleteExpired(): Promise<void> {
    for (const table of this.#expiring) {
      await deleteExpiredRows(this.queries, table);
    }
  }

  /** Whether the database took writes when it last said so, at a `ping` or a refusal. SQLite never says it. */
  get access(): Access | undefined {
    return this.#access.last;
  }

  /** Throws when the database does not answer. One that only reads does. */
  ping(): Promise<void> {
    return this.#access.ping(this.queries);
  }

  async #confirm(errors: readonly unknown[], execute: Execute): Promise<void> {
    for (const error of await this.#access.refusalsOf(errors, execute)) {
      this.#failures.refused(error as object);
    }
  }

  /** The database that an error comes from, if it is one of theirs. */
  originOf(error: unknown): Origin | undefined {
    return this.#failures.originOf(error);
  }

  /** Why the database could not answer a query, if it is not the query itself, whatever wrapped its error. */
  outageOf(error: unknown): Outage | undefined {
    return this.#failures.outageOf(error);
  }

  /** The `409` of a write that a constraint refused, whatever wrapped its error. */
  conflictOf(error: unknown): ConflictError | undefined {
    return this.#failures.conflictOf(error);
  }

  /** Throws when a table that `expires` names cannot be read: each request that needs it would fail. */
  async checkTables(): Promise<void> {
    for (const table of this.#expiring) {
      try {
        await this.queries.selectFrom(table).select('id').limit(0).execute();
      } catch (cause) {
        throw new Error(`The API needs the table ${table} and cannot read it: is its migration applied?`, { cause });
      }
    }
  }

  /** The migrations of `database/migrations`, with when each was applied. */
  migrations(folder = migrationsFolder): Promise<readonly Migration[]> {
    return readMigrations(this.queries, folder);
  }

  /**
   * Applies the migrations of `database/migrations` that wait, and gives their names. Each is in a transaction, unless
   * its first line refuses it.
   */
  migrate(folder = migrationsFolder): Promise<readonly string[]> {
    return this.#onScripts((scripts) => applyMigrations(scripts, folder));
  }

  /**
   * Drops every table of the database with its rows, that of the migrations included, for `migrate` to write them
   * again: the whole file with SQLite, the schema that is open with PostgreSQL, and the whole database with MySQL,
   * whose user needs the right to create it again. What else they hold goes too, whoever made it.
   */
  erase(): Promise<void> {
    return this.#onScripts(eraseWith);
  }

  // The connection of the scripts is another one when the driver has it.
  async #onScripts<R>(work: (scripts: Target) => Promise<R>): Promise<R> {
    const { driver, queries } = this;

    if (driver.openForScripts === undefined) {
      return work({ driver, queries, connection: this.#connection });
    }

    const connection = driver.openForScripts(this.#url);
    const scripts: Queries = new Kysely({ dialect: connection.dialect });

    try {
      return await work({ driver, queries: scripts, connection });
    } finally {
      await scripts.destroy();
    }
  }

  /** Closes the connections, those to the replica included, once their queries have ended. */
  async close(): Promise<void> {
    await Promise.all([this.#queries.destroy(), this.replica.close()]);
  }
}
