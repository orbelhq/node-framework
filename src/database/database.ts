import { AsyncLocalStorage } from 'node:async_hooks';

import { Kysely, sql } from 'kysely';

import { type Connection, type DatabaseDriver, type Insertion, type Queries, upsertOnConflict } from './driver.ts';
import { applyMigrations, type Migration, migrationsFolder, readMigrations } from './migrations.ts';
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

// The error of several addresses, such as those of localhost, has a code and no message.
function reasonOf({ message, code }: { readonly message?: string; readonly code?: string }): string {
  return message === '' ? String(code) : String(message);
}

/** The SQL database of an API, at its `DATABASE_URL`. It connects with its first query. */
export class Database {
  readonly driver: DatabaseDriver;
  readonly #url: string;
  readonly #connection: Connection;
  readonly #queries: Queries;
  // Followed by each `await` of the work: a table that was made before the transaction then writes in it.
  readonly #transaction = new AsyncLocalStorage<Queries>();

  /** Opens a URL with SQLite, included and which has one connection, or with one of the drivers given. */
  constructor(url: string, drivers: readonly DatabaseDriver[] = [], maxConnections?: number) {
    this.#url = url;
    this.driver = driverOf(url, drivers);
    this.#connection = this.driver.open(url, maxConnections);
    this.#queries = new Kysely({ dialect: this.#connection.dialect });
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
      : this.#queries.transaction().execute((transaction) => this.#transaction.run(transaction, work));
  }

  /**
   * Makes an insertion change these columns of the row that already has its `id`, or leave that row alone when there is
   * none to change: `database.upsert(queries.insertInto('sessions').values(row), row)`.
   */
  upsert(insertion: Insertion, update: Readonly<Record<string, unknown>>): Insertion {
    const { upsert = upsertOnConflict } = this.driver;

    return upsert(insertion, update);
  }

  /** Throws when the database does not answer. */
  async ping(): Promise<void> {
    try {
      await sql`SELECT 1`.execute(this.queries);
    } catch (cause) {
      throw new Error(`The database of DATABASE_URL does not answer: ${reasonOf(cause as Error)}`, { cause });
    }
  }

  /** The migrations of `database/migrations`, with when each was applied. */
  migrations(folder = migrationsFolder): Promise<readonly Migration[]> {
    return readMigrations(this.queries, folder);
  }

  /** Applies the migrations of `database/migrations` that wait, each in a transaction, and gives their names. */
  async migrate(folder = migrationsFolder): Promise<readonly string[]> {
    const { driver, queries } = this;

    if (driver.openForScripts === undefined) {
      return applyMigrations({ driver, queries, connection: this.#connection }, folder);
    }

    const connection = driver.openForScripts(this.#url);
    const scripts: Queries = new Kysely({ dialect: connection.dialect });

    try {
      return await applyMigrations({ driver, queries: scripts, connection }, folder);
    } finally {
      await scripts.destroy();
    }
  }

  /** Closes the connections, once their queries have ended. */
  close(): Promise<void> {
    return this.#queries.destroy();
  }
}
