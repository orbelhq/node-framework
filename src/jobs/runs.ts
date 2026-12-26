import { randomUUID } from 'node:crypto';

import { type RawBuilder, sql } from 'kysely';

import type { Database } from '../database/index.ts';
import { dialectOf, type JobsDialect, readNow } from './dialect.ts';
import { type Failure, failureOf, type Trial } from './failure.ts';
import { WorkerSigns } from './signs.ts';
import { type JobRow, priorities } from './table.ts';

/** A job whose time has come, as a worker reads it before it takes it. */
export interface DueJob extends Trial {
  readonly id: string;
  readonly name: string;
  readonly lease: number;
}

/** A job that a worker took. */
export interface TakenJob extends DueJob {
  readonly leaseId: string;
  readonly payload: string;
}

/** What a worker finds: the jobs of the highest priority that are due, or else how long until the next one. */
export interface Found {
  readonly now: number;
  readonly jobs: readonly DueJob[];
  readonly wait: number;
}

const columns = [
  'id',
  'name',
  'attempts',
  'max_attempts',
  'retry_wait_ms',
  'lease_ms',
  'expires_at',
  'available_at',
] as const;

// PostgreSQL gives a BIGINT as a text.
type Read = Readonly<Pick<JobRow, 'id' | 'name' | 'attempts' | 'max_attempts'>> &
  Readonly<Record<'retry_wait_ms' | 'lease_ms' | 'available_at', number | string>> &
  Readonly<{ expires_at: number | string | null }>;

function dueJob(row: Read): DueJob {
  return {
    id: row.id,
    name: row.name,
    attempt: row.attempts + 1,
    maxAttempts: row.max_attempts,
    retryWait: Number(row.retry_wait_ms),
    lease: Number(row.lease_ms),
    expiresAt: row.expires_at === null ? null : Number(row.expires_at),
  };
}

/** What a worker reads and writes in `orbel_jobs`. Each write is a transaction of its own. */
export class JobRuns {
  readonly signs: WorkerSigns;
  readonly #database: Database;
  readonly #names: readonly string[];
  readonly #dialect: JobsDialect;
  readonly #now: RawBuilder<number>;

  /** `names` are those of the jobs that the worker declares: it leaves the others to another release. */
  constructor(database: Database, names: readonly string[]) {
    this.signs = new WorkerSigns(database);
    this.#database = database;
    this.#names = names;
    this.#dialect = dialectOf(database.driver);
    this.#now = sql.raw(this.#dialect.now);
  }

  get #queries() {
    return this.#database.queries.$extendTables<{ orbel_jobs: JobRow }>();
  }

  /** Finds the first declared jobs that are due, `count` at most. */
  async find(count: number): Promise<Found> {
    const now = await readNow(this.#queries, this.#dialect);
    let wait = Infinity;

    for (const priority of Object.values(priorities)) {
      const rows = await this.#first(priority, count);
      const due = rows.filter(({ available_at: time }) => Number(time) <= now);

      if (due.length > 0) {
        return { now, jobs: due.map(dueJob), wait: 0 };
      }

      wait = Math.min(wait, ...rows.map(({ available_at: time }) => Number(time) - now));
    }

    return { now, jobs: [], wait };
  }

  async #first(priority: number, count: number): Promise<readonly Read[]> {
    const rows: unknown = await this.#queries
      .selectFrom('orbel_jobs')
      .select(columns)
      .where('priority', '=', priority)
      .where('available_at', 'is not', null)
      .where('name', 'in', this.#names)
      .orderBy('available_at')
      .orderBy('id')
      .limit(count)
      .execute();

    return rows as readonly Read[];
  }

  /** Holds a job for its lease, unless another worker was faster or the job changed. */
  take(job: DueJob): Promise<TakenJob | undefined> {
    const leaseId = randomUUID();

    return this.alone(async () => {
      const { numUpdatedRows } = await this.#asFound(job)
        .set({ state: 'running', attempts: job.attempt, lease_id: leaseId, available_at: this.#in(job.lease) })
        .executeTakeFirstOrThrow();

      if (numUpdatedRows === 0n) {
        return undefined;
      }

      await this.signs.give(job.lease);

      return { ...job, leaseId, payload: await this.#payloadOf(job) };
    });
  }

  /** Fails a job that does not run, unless another worker was faster. */
  drop(job: DueJob, reason: string): Promise<boolean> {
    return this.alone(async () => {
      const { numUpdatedRows } = await this.#asFound(job)
        .set({ state: 'failed', lease_id: null, last_error: reason, available_at: null })
        .executeTakeFirstOrThrow();

      return numUpdatedRows > 0n;
    });
  }

  /** Deletes a job that is done. Answers whether it was still its worker's. */
  end(job: TakenJob): Promise<boolean> {
    return this.alone(async () => {
      const isDeleted = await this.#delete(job);

      await this.signs.give();

      return isDeleted;
    });
  }

  /** Deletes a job and runs `work` in one transaction. Throws before `work` when the job is no longer its worker's. */
  complete<R>(job: TakenJob, work: () => Promise<R>): Promise<R> {
    return this.#database.transaction(async () => {
      if (!(await this.#delete(job))) {
        throw new Error(`The lease of the job ${job.name} ended: another worker may run it.`);
      }

      return work();
    });
  }

  async #delete({ id, leaseId }: TakenJob): Promise<boolean> {
    const { numDeletedRows } = await this.#queries
      .deleteFrom('orbel_jobs')
      .where('id', '=', id)
      .where('lease_id', '=', leaseId)
      .executeTakeFirstOrThrow();

    return numDeletedRows > 0n;
  }

  /** Writes the failure of a job, and gives what becomes of it, unless it was no longer its worker's. */
  fail(job: TakenJob, message: string): Promise<Failure | undefined> {
    return this.alone(async () => {
      const failure = failureOf(job, await readNow(this.#queries, this.#dialect), message);
      const state = failure.nextAt === null ? 'failed' : 'queued';
      const { numUpdatedRows } = await this.#queries
        .updateTable('orbel_jobs')
        .set({ state, lease_id: null, last_error: failure.message, available_at: failure.nextAt })
        .where('id', '=', job.id)
        .where('lease_id', '=', job.leaseId)
        .executeTakeFirstOrThrow();

      await this.signs.give();

      return numUpdatedRows > 0n ? failure : undefined;
    });
  }

  #in(milliseconds: number): RawBuilder<number> {
    return sql`${this.#now} + ${milliseconds}`;
  }

  // The attempts change each time that a worker takes the job, and its time when it is moved.
  #asFound({ id, attempt }: DueJob) {
    return this.#queries
      .updateTable('orbel_jobs')
      .where('id', '=', id)
      .where('attempts', '=', attempt - 1)
      .where('available_at', '<=', this.#now);
  }

  async #payloadOf({ id }: DueJob): Promise<string> {
    const row = await this.#queries.selectFrom('orbel_jobs').select('payload').where('id', '=', id).executeTakeFirst();

    return String(row?.payload);
  }

  /**
   * Runs `work` in a transaction of its own, and again when the database undid it to break a deadlock: nothing of it is
   * then written. No handler is part of it.
   */
  async alone<R>(work: () => Promise<R>): Promise<R> {
    try {
      return await this.#database.transaction(work);
    } catch (error) {
      if (!this.#dialect.deadlocks.includes((error as { readonly code?: unknown }).code)) {
        throw error;
      }

      return this.alone(work);
    }
  }
}
