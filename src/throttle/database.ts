import { createHash } from 'node:crypto';

import { sql } from 'kysely';

import type { Database } from '../database/index.ts';
import type { RateCounter } from './throttle.ts';

// Kysely takes a type here, and no interface.
type Row = Readonly<{
  id: string;
  hits: number;
  /** In seconds since 1970. */
  expires_at: number;
}>;

/**
 * Counts the requests of a limit in the database of the API, that its instances share:
 * `throttle({ requests: 5, seconds: 60, counter: new DatabaseCounter(app.database, 'sign-in') })`. Each limit has its
 * own name. The table is one of your migrations, the same for SQLite, PostgreSQL and MySQL:
 *
 * ```sql
 * CREATE TABLE counters (id VARCHAR(64) PRIMARY KEY, hits BIGINT NOT NULL, expires_at BIGINT NOT NULL);
 * CREATE INDEX counters_expires_at ON counters (expires_at);
 * ```
 *
 * Each request writes a row, even the one that is refused: keep it for the limits that must be exact, such as that of a
 * sign-in, behind a wider `throttle` in memory.
 */
export class DatabaseCounter implements RateCounter {
  readonly #database: Database;
  readonly #name: string;

  constructor(database: Database, name: string) {
    this.#database = database;
    this.#name = name;
    database.expires('counters');
  }

  // The first query holds the row until the end of the transaction: the second one reads the count of this request.
  hit(client: string, until: number): Promise<number> {
    const id = createHash('sha256')
      .update(JSON.stringify([this.#name, client, until]))
      .digest('hex');

    return this.#database.transaction(async () => {
      await this.#add({ id, hits: 1, expires_at: until });

      return this.#read(id);
    });
  }

  async #add(row: Row): Promise<void> {
    const insertion = this.#database.queries.insertInto('counters').values(row);

    await this.#database.upsert(insertion, { hits: sql`counters.hits + 1` }).execute();
  }

  // PostgreSQL gives a BIGINT as a text.
  async #read(id: string): Promise<number> {
    const queries = this.#database.queries.$extendTables<{ counters: { id: string; hits: number | string } }>();
    const { hits } = await queries.selectFrom('counters').select('hits').where('id', '=', id).executeTakeFirstOrThrow();

    return Number(hits);
  }
}
