import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { Table, type TableOptions } from './table.ts';

// A write waits up to 5 seconds for another process to finish its own, instead of failing at once.
const busyTimeout = 5000;

/** The SQLite file of the application, or a database in memory for a test (`:memory:`). */
export class Database {
  readonly #sqlite: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.#sqlite = new DatabaseSync(path, { timeout: busyTimeout });
    this.#sqlite.exec('PRAGMA journal_mode = WAL');
  }

  /** The table of a model, created on first use: `database.table<User>('users', { unique: ['email'] })`. */
  table<T extends object>(name: string, options: TableOptions<T> = {}): Table<T> {
    const connection = { sqlite: this.#sqlite, transaction: <R>(work: () => R): R => this.transaction(work) };

    return new Table(connection, { ...options, name });
  }

  /**
   * Runs the work whole or not at all: an error undoes its changes. One inside another joins it.
   * The work is synchronous: a promise would outlive the transaction.
   */
  transaction<R>(work: () => R): R {
    if (this.#sqlite.isTransaction) {
      return work();
    }

    this.#sqlite.exec('BEGIN IMMEDIATE');

    return this.#finish(work);
  }

  #finish<R>(work: () => R): R {
    try {
      const result = work();

      this.#sqlite.exec('COMMIT');

      return result;
    } catch (error) {
      this.#sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  /** Closes the file. The database cannot be used any more. */
  close(): void {
    this.#sqlite.close();
  }
}
