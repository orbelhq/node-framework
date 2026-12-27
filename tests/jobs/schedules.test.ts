import { beforeEach, expect, test } from 'bun:test';
import { sql } from 'kysely';

import { job } from '../../src/jobs/job.ts';
import { JobRuns } from '../../src/jobs/runs.ts';
import { declaredSchedule, schedule, ScheduledRun, type ScheduleOptions } from '../../src/jobs/schedule.ts';
import { Schedules } from '../../src/jobs/schedules.ts';
import { createConfig } from '../../src/config/index.ts';
import { Log } from '../../src/log/index.ts';
import { readLine } from '../log/lines.ts';
import { FaultyDatabase } from './faulty.ts';

const name = 'orders.cancel_unpaid';
const cancel = job(name, ScheduledRun);
const now = Date.parse('2027-01-05T12:00Z');
const threeOClock = Date.parse('2027-01-06T03:00Z');
const oneDay = 86_400_000;
const lines: string[] = [];

let faulty = await FaultyDatabase.create();

beforeEach(async () => {
  faulty = await FaultyDatabase.create();
  lines.length = 0;
});

/** The schedules of a worker that has just started: its first sign of life is given. */
async function started(cron: string, options?: ScheduleOptions): Promise<{ schedules: Schedules; runs: JobRuns }> {
  const runs = new JobRuns(faulty.database, [name]);
  const declared = declaredSchedule(schedule(cancel, cron, options), { maxAttempts: 10, lease: 300 });

  await runs.signs.give();

  const logger = new Log(createConfig({ writeLog: (line) => lines.push(line) }));

  return { runs, schedules: new Schedules({ database: faulty.database, runs, schedules: [declared], logger }) };
}

async function rows(table: string): Promise<readonly Readonly<Record<string, unknown>>[]> {
  const found = await sql<Record<string, unknown>>`SELECT * FROM ${sql.table(table)}`.execute(faulty.database.queries);

  return found.rows;
}

async function plannedTimes(): Promise<readonly number[]> {
  return (await rows('orbel_jobs')).map(({ payload }) => ScheduledRun.parse(JSON.parse(String(payload))).scheduled_at);
}

async function change(cron: string, time: number): Promise<void> {
  await sql`UPDATE orbel_job_schedules SET cron = ${cron}, next_at = ${time}`.execute(faulty.database.queries);
}

test('a new schedule has missed nothing, and says how long until its first time', async () => {
  const { schedules } = await started('0 3 * * *');

  expect(await schedules.record(now)).toBe(threeOClock - now);
  expect(await rows('orbel_job_schedules')).toEqual([
    { name, cron: '0 3 * * *', time_zone: 'UTC', next_at: threeOClock },
  ]);
  expect(await plannedTimes()).toEqual([]);
});

test('a time that comes is one job, with the options of the schedule', async () => {
  const { schedules } = await started('0 3 * * *', { priority: 'high', maxAttempts: 2 });

  await schedules.record(now);
  expect(await schedules.record(threeOClock - 1)).toBe(1);
  expect(await schedules.record(threeOClock)).toBe(0);
  expect(await schedules.record(threeOClock)).toBe(oneDay);
  expect(await rows('orbel_jobs')).toMatchObject([{ name, state: 'queued', priority: 1, max_attempts: 2 }]);
  expect(await plannedTimes()).toEqual([threeOClock]);
});

test('runs that were missed are one job, for the last time planned', async () => {
  const { schedules } = await started('0 3 * * *');

  await schedules.record(now);
  await schedules.record(threeOClock + 5 * oneDay + 61_000);
  expect(await plannedTimes()).toEqual([threeOClock + 5 * oneDay]);
  expect(await rows('orbel_job_schedules')).toMatchObject([{ next_at: threeOClock + 6 * oneDay }]);
});

test('a missed run may be skipped, and is then only logged', async () => {
  const { schedules } = await started('0 3 * * *', { missed: 'skip' });

  await schedules.record(now);
  await schedules.record(threeOClock + 60_001);
  expect(await plannedTimes()).toEqual([]);
  expect(lines.map(readLine)).toMatchObject([
    { level: 'info', message: 'a run was missed, and is skipped', fields: { job: name, scheduled_at: threeOClock } },
  ]);
  await schedules.record(threeOClock + oneDay + 60_000);
  expect(await plannedTimes()).toEqual([threeOClock + oneDay]);
});

test('of two workers, one records the run, and the other looks at the row again', async () => {
  const [one, other] = [await started('0 3 * * *'), await started('0 3 * * *')];

  await one.schedules.record(now);
  await other.schedules.record(now);
  expect(await one.schedules.record(threeOClock)).toBe(0);
  expect(await other.schedules.record(threeOClock)).toBe(0);
  expect(await other.schedules.record(threeOClock)).toBe(oneDay);
  expect(await plannedTimes()).toEqual([threeOClock]);
});

test('a job that cannot be stored leaves its time to come again', async () => {
  const { schedules } = await started('0 3 * * *');

  await schedules.record(now);
  faulty.faults.push({ query: 'INSERT INTO orbel_jobs', error: new Error('no room') });
  await expect(schedules.record(threeOClock)).rejects.toThrow('no room');
  expect(await rows('orbel_job_schedules')).toMatchObject([{ next_at: threeOClock }]);
  await schedules.record(threeOClock);
  expect(await plannedTimes()).toEqual([threeOClock]);
});

test('a run that a deadlock undid is recorded once', async () => {
  const { schedules } = await started('0 3 * * *');

  await schedules.record(now);
  faulty.faults.push({ query: 'INSERT INTO orbel_jobs', error: Object.assign(new Error('undone'), { code: '40P01' }) });
  await schedules.record(threeOClock);
  expect(await plannedTimes()).toEqual([threeOClock]);
});

test('a worker that starts gives a schedule its values, and the older one leaves them', async () => {
  const old = await started('0 3 * * *');

  await old.schedules.record(now);
  // Both may start in the same millisecond.
  await sql`UPDATE orbel_job_workers SET started_at = 0`.execute(faulty.database.queries);

  const { schedules } = await started('0 4 * * *');

  expect(await schedules.record(now)).toBe(threeOClock + 3_600_000 - now);
  expect(await old.schedules.record(threeOClock)).toBe(0);
  expect(await old.schedules.record(threeOClock)).toBe(Infinity);
  expect(await rows('orbel_job_schedules')).toMatchObject([{ cron: '0 4 * * *' }]);
  expect(await plannedTimes()).toEqual([]);
});

test('the last worker that lives gives the row its values again, from now', async () => {
  const { schedules } = await started('0 4 * * *');
  const old = await started('0 3 * * *');

  await schedules.record(now);
  await change('0 3 * * *', 0);
  await old.runs.signs.end();
  await schedules.record(threeOClock + 3_600_000);
  await schedules.record(threeOClock + 3_600_000);
  expect(await rows('orbel_job_schedules')).toMatchObject([
    { cron: '0 4 * * *', next_at: threeOClock + 3_600_000 + oneDay },
  ]);
});

test('a worker without a schedule asks the database nothing', async () => {
  const runs = new JobRuns(faulty.database, [name]);
  const logger = new Log(createConfig());
  const schedules = new Schedules({ database: faulty.database, runs, schedules: [], logger });

  await sql`DROP TABLE orbel_job_schedules`.execute(faulty.database.queries);
  expect(await schedules.record(now)).toBe(Infinity);
});
