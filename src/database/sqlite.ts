import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

import { sql, type SqliteDatabase, SqliteDialect, type SqliteStatement } from 'kysely';

import { type Connection, type DatabaseDriver, type Outage, outagesOf, upsertOnConflict } from './driver.ts';

// A write waits up to 5 seconds for another process to finish its own, instead of failing at once.
const busyTimeout = 5000;

// A foreign key, a primary key and a unique value. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set([787, 1555, 2067]);

function toInput(value: unknown): SQLInputValue {
  return (typeof value === 'boolean' ? Number(value) : value) as SQLInputValue;
}

/** A statement of Node.js as Kysely runs it. */
class Statement implements SqliteStatement {
  readonly #statement: StatementSync;
  readonly reader: boolean;

  constructor(statement: StatementSync) {
    this.#statement = statement;
    this.reader = statement.columns().length > 0;
  }

  all(parameters: readonly unknown[]): unknown[] {
    return this.#statement.all(...parameters.map(toInput));
  }

  run(parameters: readonly unknown[]): ReturnType<SqliteStatement['run']> {
    return this.#statement.run(...parameters.map(toInput));
  }

  iterate(parameters: readonly unknown[]): IterableIterator<unknown> {
    return this.#statement.iterate(...parameters.map(toInput));
  }
}

// Another process writes for longer than the time to wait.
const outages = outagesOf([5, 261, 517], []);

function outageOf(error: unknown): Outage | undefined {
  return outages.get((error as { readonly errcode?: unknown }).errcode);
}

/**
 * Keeps the writes in a log beside the file, so that the reads do not wait for them. SQLite refuses at once, without
 * its own wait, some of the processes that ask for it together on a new file: they ask again.
 */
export function useWriteAheadLog(sqlite: Pick<DatabaseSync, 'exec'>, end = Date.now() + busyTimeout): void {
  try {
    sqlite.exec('PRAGMA journal_mode = WAL');
  } catch (error) {
    if (outageOf(error) === undefined || Date.now() >= end) {
      throw error;
    }

    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    useWriteAheadLog(sqlite, end);
  }
}

/** The SQLite of Node.js as Kysely uses it, opened by its first query. */
class SqliteFile implements SqliteDatabase {
  readonly #path: string;
  #sqlite: DatabaseSync | undefined;

  constructor(url: string) {
    this.#path = url.replace(/^sqlite:(\/\/)?/, '');
  }

  open(): DatabaseSync {
    return (this.#sqlite ??= this.#create());
  }

  #create(): DatabaseSync {
    mkdirSync(dirname(this.#path), { recursive: true });

    const sqlite = new DatabaseSync(this.#path, { timeout: busyTimeout });

    useWriteAheadLog(sqlite);

    return sqlite;
  }

  get inTransaction(): boolean {
    return this.open().isTransaction;
  }

  prepare(text: string): SqliteStatement {
    return new Statement(this.open().prepare(text));
  }

  close(): void {
    this.open().close();
  }
}

function open(url: string): Connection {
  const file = new SqliteFile(url);

  return {
    dialect: new SqliteDialect({ database: () => Promise.resolve(file) }),
    // The transaction is the one of the only connection.
    runScript: (_transaction, script) => {
      file.open().exec(script);

      return Promise.resolve();
    },
  };
}

function isConflict(error: unknown): boolean {
  return conflicts.has((error as { readonly errcode?: unknown }).errcode);
}

// The views go first, then the virtual tables, which take their own tables with them. The script is one transaction, so
// that an API that runs meanwhile sees the tables before it or none.
const eraser = `
  SELECT 'PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE; ' || coalesce(group_concat(statement, ' '), '')
    || ' COMMIT; PRAGMA foreign_keys = ON;' AS script
  FROM (
    SELECT 'DROP ' || type || ' IF EXISTS "' || replace(name, '"', '""') || '";' AS statement FROM sqlite_master
    WHERE type IN ('table', 'view') AND substr(name, 1, 7) <> 'sqlite_'
    ORDER BY type = 'table', sql NOT LIKE 'CREATE VIRTUAL%'
  )`;

/** SQLite, included in Node.js: `sqlite:storage/database.sqlite`. */
export const sqlite: DatabaseDriver = {
  name: 'sqlite',
  schemes: ['sqlite'],
  // Without AUTOINCREMENT, a new row may take the id of a deleted one.
  columns: { id: 'INTEGER PRIMARY KEY AUTOINCREMENT', time: 'TEXT', longText: 'TEXT', quote: '"' },
  open,
  isConflict,
  outageOf,
  eraser,
  keepsSchemaChanges: false,
  // Its first write gives a transaction the whole file: SQLite has no SELECT ... FOR UPDATE.
  lock: async (transaction, table, id) => {
    await sql`UPDATE ${sql.table(table)} SET id = id WHERE id = ${id}`.execute(transaction);
  },
  upsert: upsertOnConflict,
  toId: (id) => sql.val(id),
  toTime: (time) => time,
};
