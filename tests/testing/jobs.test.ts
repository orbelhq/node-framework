import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { App } from '../../src/http/index.ts';
import { job, type JobList, schedule, ScheduledRun } from '../../src/jobs/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { runJobs } from '../../src/testing/jobs.ts';
import { createJobsTables } from '../jobs/tables.ts';

const countdown = job('orders.count_down', z.object({ from: z.int() }));

const seen: number[] = [];

function countdownJobs(app: App): JobList {
  const jobs = app.queue(countdown);

  return [
    countdown.handle(async ({ from }) => {
      seen.push(from);

      if (from > 0) {
        await jobs.enqueue('orders.count_down', { from: from - 1 });
      }
    }),
  ];
}

test('the jobs that are due run, those that they enqueue too, and those of later stay', async () => {
  const app = new App(testConfig()).jobs(countdownJobs);
  const jobs = app.queue(countdown);

  await createJobsTables(app.database);
  await jobs.enqueue('orders.count_down', { from: 2 });
  await jobs.enqueueAt('orders.count_down', { from: 9 }, new Date(Date.now() + 60_000));

  expect(await runJobs(app)).toBe(3);
  expect(seen).toEqual([2, 1, 0]);
  expect(await runJobs(app)).toBe(0);
});

test('a job that fails is an error of the test, that names it', async () => {
  const cause = new Error('no paper');
  const app = new App(testConfig()).jobs(() => [countdown.handle(() => Promise.reject(cause))]);

  await createJobsTables(app.database);
  await app.queue(countdown).enqueue('orders.count_down', { from: 1 });

  const failure: unknown = await runJobs(app).catch((error: unknown) => error);

  expect(failure).toMatchObject({ message: 'The job orders.count_down failed: no paper', cause });
});

test('a regular job runs once its time has come, with the time planned', async () => {
  const cancel = job('orders.cancel_unpaid', ScheduledRun);
  const planned: number[] = [];
  const app = new App(testConfig()).jobs(() => [
    schedule(cancel, '0 3 * * *'),
    cancel.handle(({ scheduled_at: time }) => planned.push(time)),
  ]);

  await createJobsTables(app.database);
  expect(await runJobs(app)).toBe(0);
  await sql`UPDATE orbel_job_schedules SET next_at = 0`.execute(app.database.queries);
  expect(await runJobs(app)).toBe(1);
  expect(planned.map((time) => new Date(time).toISOString().slice(11))).toEqual(['03:00:00.000Z']);
  expect(await runJobs(app)).toBe(0);
});
