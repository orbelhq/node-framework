import { randomUUID } from 'node:crypto';

import { type RawBuilder, sql } from 'kysely';

import type { Database } from '../database/index.ts';
import { dialectOf, readNow } from './dialect.ts';

// How long a worker may stay silent, beside the lease of its job, before it is late.
const patience = 30_000;
const oneDay = 86_400_000;

/** The signs of life of a worker, in its row of `orbel_job_workers`. */
export class WorkerSigns {
  readonly #database: Database;
  readonly #now: RawBuilder<number>;
  readonly #id = randomUUID();
  #startedAt: number | undefined;

  constructor(database: Database) {
    this.#database = database;
    this.#now = sql.raw(dialectOf(database.driver).now);
  }

  /**
   * Says that the worker is there, and silent for the lease of a job at most. Its row comes back when it is gone, with
   * the time when it started: it is then not the last one.
   */
  async give(lease = 0): Promise<void> {
    this.#startedAt ??= await readNow(this.#database.queries, dialectOf(this.#database.driver));

    const sign = { seen_at: this.#now, expected_by: sql`${this.#now} + ${patience + lease}` };
    const row = { id: this.#id, started_at: this.#startedAt, ...sign };

    await this.#database.upsert(this.#database.queries.insertInto('orbel_job_workers').values(row), sign).execute();
  }

  /** Whether this worker is the last one that started, among those that live. */
  async areLast(): Promise<boolean> {
    const last = await this.#database.queries
      .selectFrom('orbel_job_workers')
      .select('id')
      .where('expected_by', '>=', this.#now)
      .orderBy('started_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();

    return last?.id === this.#id;
  }

  /** Deletes the rows of the workers that are gone for more than a day. */
  async forgetOthers(): Promise<void> {
    await this.#database.queries
      .deleteFrom('orbel_job_workers')
      .where('expected_by', '<', sql`${this.#now} - ${oneDay}`)
      .execute();
  }

  /** Deletes the row of the worker, that stops. */
  async end(): Promise<void> {
    await this.#database.queries.deleteFrom('orbel_job_workers').where('id', '=', this.#id).execute();
  }
}
