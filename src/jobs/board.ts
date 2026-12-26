import { sql } from 'kysely';

import type { Database } from '../database/index.ts';
import { dialectOf, readNow } from './dialect.ts';
import { runPatience } from './schedule.ts';
import { checkTables, type JobRow, type JobState, type ScheduleRow } from './table.ts';

/** A worker that gave a sign of life. The times are in milliseconds since 1970. */
export interface WorkerStatus {
  readonly id: string;
  readonly started_at: number;
  readonly seen_at: number;
  /** Whether it should have given another sign by now: it crashed, or cannot reach the database. */
  readonly late: boolean;
}

/** A job that has no attempt left. */
export interface FailedJob {
  readonly id: string;
  readonly name: string;
  readonly attempts: number;
  readonly created_at: number;
  readonly last_error: string | null;
}

/** A regular job, and its next time in milliseconds since 1970. */
export interface ScheduleStatus {
  readonly name: string;
  readonly cron: string;
  readonly time_zone: string;
  readonly next_at: number;
  /** Whether that time is over for more than a minute: no worker is free, or none declares the schedule. */
  readonly late: boolean;
}

/** A name that no handler of this code does, and how many jobs wait for one that does. */
export interface UndeclaredJob {
  readonly name: string;
  readonly jobs: number;
}

/** Where the jobs and their workers are, as `orbel jobs status --json` gives it. */
export interface JobsStatus extends Readonly<Record<JobState, number>> {
  /** How long the oldest job that is late has waited, in milliseconds. */
  readonly oldest_late_ms: number | null;
  /** The workers seen last. */
  readonly workers: readonly WorkerStatus[];
  /** The failed jobs that were recorded last. */
  readonly failures: readonly FailedJob[];
  /** The regular jobs, by their name. */
  readonly schedules: readonly ScheduleStatus[];
  /** The jobs of another release, or those whose handler was removed: they wait. */
  readonly undeclared: readonly UndeclaredJob[];
}

type Moment = number | string;
type WorkerRow = Readonly<{ id: string; started_at: Moment; seen_at: Moment; expected_by: Moment }>;

const longestList = 100;

// PostgreSQL gives a BIGINT as a text.
function momentOf(value: Moment): number {
  return Number(value);
}

/** What a person sees of the jobs, and does with those that failed. */
export class JobBoard {
  readonly #database: Database;
  readonly #declared: ReadonlySet<string>;

  /** `names` are those of the jobs that have a handler. */
  constructor(database: Database, names: readonly string[]) {
    this.#database = database;
    this.#declared = new Set(names);
  }

  get #queries() {
    return this.#database.queries.$extendTables<{
      orbel_jobs: JobRow;
      orbel_job_schedules: ScheduleRow;
      orbel_job_workers: WorkerRow;
    }>();
  }

  /** Throws when the database does not answer, or has no table for the jobs. */
  async check(): Promise<void> {
    await this.#database.ping();
    await checkTables(this.#database, 'This command');
  }

  /**
   * Counts the jobs, and lists the regular ones, then the workers, the failed jobs and the undeclared names, 100 of
   * each at most.
   */
  async status(): Promise<JobsStatus> {
    const now = await readNow(this.#queries, dialectOf(this.#database.driver));

    return {
      ...(await this.#counts()),
      oldest_late_ms: await this.#oldestAge(now),
      workers: await this.#workers(now),
      failures: await this.#failures(),
      schedules: await this.#schedules(now),
      undeclared: await this.#undeclared(),
    };
  }

  async #counts(): Promise<Readonly<Record<JobState, number>>> {
    const rows = await this.#queries
      .selectFrom('orbel_jobs')
      .select(['state', ({ fn }) => fn.countAll().as('jobs')])
      .groupBy('state')
      .execute();

    return {
      queued: 0,
      running: 0,
      failed: 0,
      ...Object.fromEntries(rows.map(({ state, jobs }) => [state, Number(jobs)])),
    };
  }

  // A job that failed has no time, and one that runs has the end of its lease.
  async #oldestAge(now: number): Promise<number | null> {
    const row = await this.#queries
      .selectFrom('orbel_jobs')
      .select('available_at')
      .where('available_at', '<', now)
      .orderBy('available_at')
      .limit(1)
      .executeTakeFirst();

    return row === undefined ? null : now - Number(row.available_at);
  }

  async #workers(now: number): Promise<readonly WorkerStatus[]> {
    const rows = await this.#queries
      .selectFrom('orbel_job_workers')
      .selectAll()
      .orderBy('seen_at', 'desc')
      .orderBy('id')
      .limit(longestList)
      .execute();

    return rows.map(({ id, started_at: started, seen_at: seen, expected_by: expected }) => ({
      id,
      started_at: momentOf(started),
      seen_at: momentOf(seen),
      late: momentOf(expected) < now,
    }));
  }

  async #failures(): Promise<readonly FailedJob[]> {
    const rows = await this.#queries
      .selectFrom('orbel_jobs')
      .select(['id', 'name', 'attempts', 'created_at', 'last_error'])
      .where('state', '=', 'failed')
      .orderBy('created_at', 'desc')
      .orderBy('id')
      .limit(longestList)
      .execute();

    return rows.map(({ created_at: created, ...row }) => ({ ...row, created_at: momentOf(created) }));
  }

  async #schedules(now: number): Promise<readonly ScheduleStatus[]> {
    const rows = await this.#queries.selectFrom('orbel_job_schedules').selectAll().orderBy('name').execute();

    return rows.map(({ next_at: next, ...row }) => ({
      ...row,
      next_at: momentOf(next),
      late: now - momentOf(next) > runPatience,
    }));
  }

  async #undeclared(): Promise<readonly UndeclaredJob[]> {
    const rows = await this.#queries
      .selectFrom('orbel_jobs')
      .select(['name', ({ fn }) => fn.countAll().as('jobs')])
      .where('state', '!=', 'failed')
      .groupBy('name')
      .orderBy('name')
      .execute();

    return rows
      .filter(({ name }) => !this.#declared.has(name))
      .slice(0, longestList)
      .map(({ name, jobs }) => ({ name, jobs: Number(jobs) }));
  }

  /** Gives a failed job all of its attempts again, from now and without an end. Throws for any other. */
  async retry(id: string): Promise<void> {
    const { numUpdatedRows } = await this.#queries
      .updateTable('orbel_jobs')
      .set({
        state: 'queued',
        attempts: 0,
        expires_at: null,
        available_at: sql.raw(dialectOf(this.#database.driver).now),
      })
      .where('id', '=', id)
      .where('state', '=', 'failed')
      .executeTakeFirstOrThrow();

    await this.#checkFound(id, numUpdatedRows);
  }

  /** Deletes a failed job, whose key is then free. Throws for any other. */
  async delete(id: string): Promise<void> {
    const { numDeletedRows } = await this.#queries
      .deleteFrom('orbel_jobs')
      .where('id', '=', id)
      .where('state', '=', 'failed')
      .executeTakeFirstOrThrow();

    await this.#checkFound(id, numDeletedRows);
  }

  async #checkFound(id: string, changes: bigint): Promise<void> {
    if (changes === 0n) {
      const row = await this.#queries.selectFrom('orbel_jobs').select('state').where('id', '=', id).executeTakeFirst();
      const reason = row === undefined ? 'there is no job' : `the job is ${row.state}, and only a failed one changes`;

      throw new Error(`Nothing changed for the id ${JSON.stringify(id)}: ${reason}.`);
    }
  }
}
