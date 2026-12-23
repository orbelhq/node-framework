import { createHash } from 'node:crypto';

import type { SessionStore } from '../cache/index.ts';
import type { Database } from '../database/index.ts';

// Kysely takes a type here, and no interface.
type Row = Readonly<{
  id: string;
  content: string;
  /** In seconds since 1970. */
  expires_at: number;
}>;

// The digits of a hash, that every database compares alike, whatever its collation.
function idOf(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * Keeps the sessions in the database of the API, for the machines that share it:
 * `app.sessionStore(new DatabaseSessions(app.database))`. Its table is one of your migrations, the same for SQLite,
 * PostgreSQL and MySQL:
 *
 * ```sql
 * CREATE TABLE sessions (id VARCHAR(64) PRIMARY KEY, content TEXT NOT NULL, expires_at BIGINT NOT NULL);
 * CREATE INDEX sessions_expires_at ON sessions (expires_at);
 * ```
 *
 * An expired session opens nothing, but its row stays until `deleteExpired`.
 */
export class DatabaseSessions implements SessionStore {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  get #queries() {
    return this.#database.queries.$extendTables<{ sessions: Row }>();
  }

  async get(key: string): Promise<unknown> {
    const row = await this.#queries
      .selectFrom('sessions')
      .select('content')
      .where('id', '=', idOf(key))
      .where('expires_at', '>', now())
      .executeTakeFirst();

    return row && JSON.parse(row.content);
  }

  async set(key: string, value: unknown, seconds: number): Promise<void> {
    const row: Row = { id: idOf(key), content: JSON.stringify(value), expires_at: now() + seconds };
    const insertion = this.#queries.insertInto('sessions').values(row);
    const write =
      this.#database.driver.name === 'mysql'
        ? insertion.onDuplicateKeyUpdate(row)
        : insertion.onConflict((conflict) => conflict.column('id').doUpdateSet(row));

    await write.execute();
  }

  async delete(key: string): Promise<boolean> {
    const { numDeletedRows } = await this.#queries
      .deleteFrom('sessions')
      .where('id', '=', idOf(key))
      .executeTakeFirstOrThrow();

    return numDeletedRows > 0n;
  }

  /** Deletes the rows of the sessions whose time is over: do it now and then, on one machine or on each. */
  async deleteExpired(): Promise<void> {
    await this.#queries.deleteFrom('sessions').where('expires_at', '<=', now()).execute();
  }
}
