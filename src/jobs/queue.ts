import { randomUUID } from 'node:crypto';

import { sql, type SqlBool } from 'kysely';

import type { Database } from '../database/index.ts';
import { BrokenRule } from '../problem/index.ts';
import { dialectOf, type JobsDialect, readNow } from './dialect.ts';
import type { JobSettings } from './options.ts';
import { type JobRow, type JobState, priorities } from './table.ts';

/** What `enqueue` answers: the job, and whether it is a new one. A key that is taken gives the job that has it. */
export interface Enqueued {
  readonly id: string;
  readonly state: JobState;
  readonly created: boolean;
}

type Refusal = 'running' | 'failed' | 'not_found' | 'expires_first';

/** What `cancel` answers: `cancelled`, or the state that kept the job. */
export type CancelAnswer = 'cancelled' | Exclude<Refusal, 'expires_first'>;

/** What `reschedule` answers: `rescheduled`, the state that kept the job, or `expires_first` for a time too late. */
export type RescheduleAnswer = 'rescheduled' | Refusal;

/** A job to store: its options, and its payload in JSON. */
export type NewJob = JobSettings & Readonly<{ name: string; payload: string }>;

/** A job, by its key. */
export type KeyedJob = Readonly<{ name: string; key: string }>;

function startOf({ name, at, expiresAt }: NewJob, now: number): number {
  const start = at ?? now;

  if (expiresAt !== undefined && expiresAt <= start) {
    throw new BrokenRule(`The job ${name} would never run: its expiresAt is not after its at.`);
  }

  return start;
}

function rowOf(job: NewJob, now: number): JobRow {
  return {
    id: randomUUID(),
    name: job.name,
    payload: job.payload,
    unique_key: job.key ?? null,
    state: 'queued',
    priority: priorities[job.priority],
    attempts: 0,
    max_attempts: job.maxAttempts,
    retry_wait_ms: job.retryWait * 1000,
    lease_ms: job.lease * 1000,
    expires_at: job.expiresAt ?? null,
    available_at: startOf(job, now),
    lease_id: null,
    last_error: null,
    created_at: now,
  };
}

// A queued job refuses nothing but a time.
const refusals = { queued: 'expires_first', running: 'running', failed: 'failed' } as const;

function refusalOf(state: JobState | undefined): Refusal {
  return state === undefined ? 'not_found' : refusals[state];
}

/** The jobs that wait, in the table `orbel_jobs`. Each write is part of the transaction that is open, if any. */
export class JobQueue {
  readonly #database: Database;
  readonly #dialect: JobsDialect;

  constructor(database: Database) {
    this.#database = database;
    this.#dialect = dialectOf(database.driver);
  }

  get #queries() {
    return this.#database.queries.$extendTables<{ orbel_jobs: JobRow }>();
  }

  /** Stores a job, unless its key is taken: it then gives the job that has it, unchanged. */
  add(job: NewJob): Promise<Enqueued> {
    return this.#database.transaction(async () => {
      const row = rowOf(job, await readNow(this.#queries, this.#dialect));

      await this.#insert(row);

      return job.key === undefined
        ? { id: row.id, state: row.state, created: true }
        : this.#holderOf({ name: job.name, key: job.key }, row.id);
    });
  }

  /** Deletes a job that still waits. */
  async cancel(job: KeyedJob): Promise<CancelAnswer> {
    const refusal = await this.#change(job, async () => {
      const { numDeletedRows } = await this.#queries
        .deleteFrom('orbel_jobs')
        .where('name', '=', job.name)
        .where('unique_key', '=', job.key)
        .where('state', '=', 'queued')
        .executeTakeFirstOrThrow();

      return numDeletedRows;
    });

    return (refusal ?? 'cancelled') as CancelAnswer;
  }

  /** Moves a job that still waits to another time, in milliseconds since 1970: now for one that is over. */
  async reschedule(job: KeyedJob, time: number): Promise<RescheduleAnswer> {
    const refusal = await this.#change(job, async () => {
      const start = Math.max(time, await readNow(this.#queries, this.#dialect));
      const { numUpdatedRows } = await this.#queries
        .updateTable('orbel_jobs')
        .set({ available_at: start })
        .where('name', '=', job.name)
        .where('unique_key', '=', job.key)
        .where('state', '=', 'queued')
        .where(sql<SqlBool>`(expires_at IS NULL OR expires_at > ${start})`)
        .executeTakeFirstOrThrow();

      return numUpdatedRows;
    });

    return refusal ?? 'rescheduled';
  }

  // Of a job that starts at the same moment, the answer is the state that decided. A server holds the row first: a job
  // that it does not find then is not found, even if another request stores it meanwhile. The first write of SQLite
  // holds the whole file, so it comes before the read.
  #change(job: KeyedJob, write: () => Promise<bigint>): Promise<Refusal | undefined> {
    return this.#database.transaction(async () => {
      const isThere = !this.#dialect.holdsRows || (await this.#stateOf(job)) !== undefined;
      const isChanged = isThere && (await write()) > 0n;

      return isChanged ? undefined : refusalOf(isThere ? await this.#stateOf(job) : undefined);
    });
  }

  async #insert(row: JobRow): Promise<void> {
    const columns = sql.join(Object.keys(row).map((column) => sql.ref(column)));
    const values = sql.join(Object.values(row));
    const insertion = sql`INSERT INTO orbel_jobs (${columns}) VALUES (${values}) ${sql.raw(this.#dialect.keepRow)}`;

    await insertion.execute(this.#queries);
  }

  #selection({ name, key }: KeyedJob) {
    const selection = this.#queries
      .selectFrom('orbel_jobs')
      .select(['id', 'state'])
      .where('name', '=', name)
      .where('unique_key', '=', key);

    return this.#dialect.holdsRows ? selection.forUpdate() : selection;
  }

  // The insertion holds the row that has the key: it is there, and it is the new one if it has its id.
  async #holderOf(job: KeyedJob, newId: string): Promise<Enqueued> {
    const { id, state } = await this.#selection(job).executeTakeFirstOrThrow();

    return { id, state, created: id === newId };
  }

  async #stateOf(job: KeyedJob): Promise<JobState | undefined> {
    return (await this.#selection(job).executeTakeFirst())?.state;
  }
}
