import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

import { sql, type SqliteDatabase, SqliteDialect, type SqliteStatement } from 'kysely';

import { type Connection, type DatabaseDriver, outagesOf } from './driver.ts';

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

    sqlite.exec('PRAGMA journal_mode = WAL');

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

// Another process writes for longer than the time to wait.
const outages = outagesOf([5, 261, 517], []);

function isConflict(error: unknown): boolean {
  return conflicts.has((error as { readonly errcode?: unknown }).errcode);
}

/** SQLite, included in Node.js: `sqlite:storage/database.sqlite`. */
export const sqlite: DatabaseDriver = {
  name: 'sqlite',
  schemes: ['sqlite'],
  // Without AUTOINCREMENT, a new row may take the id of a deleted one.
  columns: { id: 'INTEGER PRIMARY KEY AUTOINCREMENT', time: 'TEXT', quote: '"' },
  open,
  isConflict,
  outageOf: (error) => outages.get((error as { readonly errcode?: unknown }).errcode),
  keepsSchemaChanges: false,
  // Its first write gives a transaction the whole file: SQLite has no SELECT ... FOR UPDATE.
  lock: async (transaction, table, id) => {
    await sql`UPDATE ${sql.table(table)} SET id = id WHERE id = ${id}`.execute(transaction);
  },
  toId: (id) => sql.val(id),
  toTime: (time) => time,
};
