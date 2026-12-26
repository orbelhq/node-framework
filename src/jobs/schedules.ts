import { sql } from 'kysely';

import type { Database } from '../database/index.ts';
import type { Logger } from '../log/index.ts';
import { dialectOf } from './dialect.ts';
import { JobQueue } from './queue.ts';
import type { JobRuns } from './runs.ts';
import type { DeclaredSchedule } from './schedule.ts';

// How often a worker looks for a schedule that another one changed.
const lookInterval = 10_000;
// How old the time planned may be before the run is missed.
const patience = 60_000;

/** What a worker needs to record its regular jobs. */
export interface SchedulesContext {
  readonly database: Database;
  readonly runs: JobRuns;
  readonly schedules: readonly DeclaredSchedule[];
  readonly logger: Logger;
}

// PostgreSQL gives a BIGINT as a text.
type ScheduleRow = Readonly<{ name: string; cron: string; time_zone: string; next_at: number | string }>;

function isOwn({ cron, timeZone }: DeclaredSchedule, row: ScheduleRow): boolean {
  return row.cron === cron && row.time_zone === timeZone;
}

/**
 * The regular jobs that a worker declares, in the table `orbel_job_schedules`. One worker records each run. When their
 * schedules differ, as during a deployment, those of the last worker started that lives are kept.
 */
export class Schedules {
  readonly #context: SchedulesContext;
  readonly #queue: JobQueue;
  /** The next time of each schedule whose row is the one declared here. */
  readonly #nextTimes = new Map<string, number>();
  #hasStarted = false;
  #lookedAt = -Infinity;

  constructor(context: SchedulesContext) {
    this.#context = context;
    this.#queue = new JobQueue(context.database);
  }

  get #queries() {
    return this.#context.database.queries.$extendTables<{ orbel_job_schedules: ScheduleRow }>();
  }

  /**
   * Records the regular jobs whose time has come, and gives the milliseconds until the next: 0 when a time had come.
   * It asks the database nothing between two times, but every 10 seconds.
   */
  async record(now: number): Promise<number> {
    const { schedules } = this.#context;

    if (schedules.length > 0 && performance.now() - this.#lookedAt >= lookInterval) {
      await this.#look(now);
    }

    const due = schedules.filter(({ name }) => Number(this.#nextTimes.get(name)) <= now);

    for (const schedule of due) {
      await this.#plan(schedule, now);
    }

    return due.length > 0 ? 0 : Math.min(...this.#nextTimes.values()) - now;
  }

  // The rows are read before the workers: a worker that finds the values of a newer one then finds that worker too.
  async #look(now: number): Promise<void> {
    const rows = await this.#rows();
    const others = this.#context.schedules.filter((schedule) => !this.#keep(schedule, rows.get(schedule.name)));

    if (others.length > 0 && (!this.#hasStarted || (await this.#context.runs.signs.areLast()))) {
      for (const schedule of others) {
        await this.#write(schedule, rows.get(schedule.name), now);
      }
    }

    this.#hasStarted = true;
    this.#lookedAt = performance.now();
  }

  async #rows(): Promise<ReadonlyMap<string, ScheduleRow>> {
    const names = this.#context.schedules.map(({ name }) => name);
    const rows = await this.#queries.selectFrom('orbel_job_schedules').selectAll().where('name', 'in', names).execute();

    return new Map(rows.map((row) => [row.name, row]));
  }

  // Keeps the next time of a row that is the one declared, and forgets that of another.
  #keep(schedule: DeclaredSchedule, row: ScheduleRow | undefined): boolean {
    if (row === undefined || !isOwn(schedule, row)) {
      this.#nextTimes.delete(schedule.name);

      return false;
    }

    this.#nextTimes.set(schedule.name, Number(row.next_at));

    return true;
  }

  // From the first time after now: a new schedule has missed nothing. When another worker writes the row first, the
  // next time finds it changed, and has this one look again.
  async #write(schedule: DeclaredSchedule, row: ScheduleRow | undefined, now: number): Promise<void> {
    const { name, cron, timeZone, times } = schedule;
    const values = { cron, time_zone: timeZone, next_at: times.next(now) };

    await this.#context.runs.alone(async () => {
      if (row === undefined) {
        await this.#add({ name, ...values });
      } else {
        await this.#change({ name, cron: row.cron, time_zone: row.time_zone }, values);
      }
    });
    this.#nextTimes.set(name, values.next_at);
  }

  async #add({ name, cron, time_zone: timeZone, next_at: next }: ScheduleRow): Promise<void> {
    const { keepSchedule } = dialectOf(this.#context.database.driver);

    await sql`INSERT INTO orbel_job_schedules (name, cron, time_zone, next_at)
      VALUES (${name}, ${cron}, ${timeZone}, ${next}) ${sql.raw(keepSchedule)}`.execute(this.#queries);
  }

  /** Changes a row that is still as it was read, and says whether it was. */
  async #change(read: Partial<ScheduleRow>, values: Partial<ScheduleRow>): Promise<boolean> {
    const { numUpdatedRows } = await this.#queries
      .updateTable('orbel_job_schedules')
      .set(values)
      .where((row) => row.and(read))
      .executeTakeFirstOrThrow();

    return numUpdatedRows > 0n;
  }

  async #plan(schedule: DeclaredSchedule, now: number): Promise<void> {
    const planned = schedule.times.last(now);
    const isSkipped = schedule.missed === 'skip' && now - planned > patience;
    const next = schedule.times.next(now);

    if (!(await this.#store(schedule, next, isSkipped ? undefined : planned))) {
      // Another worker has recorded the run, or has changed the schedule: the next turn looks at the rows again.
      this.#nextTimes.delete(schedule.name);
      this.#lookedAt = -Infinity;

      return;
    }

    this.#nextTimes.set(schedule.name, next);

    if (isSkipped) {
      this.#context.logger.info('a run was missed, and is skipped', { job: schedule.name, scheduled_at: planned });
    }
  }

  // The next time and the job are both written, or neither is.
  #store(schedule: DeclaredSchedule, next: number, planned?: number): Promise<boolean> {
    const { name, cron, timeZone, settings } = schedule;
    const read = { name, cron, time_zone: timeZone, next_at: Number(this.#nextTimes.get(name)) };

    return this.#context.runs.alone(async () => {
      const isChanged = await this.#change(read, { next_at: next });

      if (isChanged && planned !== undefined) {
        await this.#queue.add({ ...settings, name, payload: JSON.stringify({ scheduled_at: planned }) });
      }

      return isChanged;
    });
  }
}
