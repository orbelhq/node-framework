import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { job } from '../../src/jobs/job.ts';
import { JobRegistry } from '../../src/jobs/registry.ts';
import { schedule, ScheduledRun } from '../../src/jobs/schedule.ts';
import { Log } from '../../src/log/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { databaseWithJobs } from './tables.ts';

const config = testConfig({ jobMaxAttempts: 10, jobLease: 300 });
const settings = { ...config, logger: new Log(config) };
const Order = z.object({ number: z.int() });
const send = job('orders.send', Order);
const archive = job('orders.archive', Order);
const done = (): undefined => undefined;

function registryOf(database = new Database('sqlite::memory:')): JobRegistry {
  return new JobRegistry(database, settings);
}

test('each service enqueues its jobs, and two services the same one', async () => {
  const registry = registryOf(await databaseWithJobs());
  const orders = registry.queue([send]);
  const archives = registry.queue([send, archive]);

  expect((await orders.enqueue('orders.send', { number: 1 })).created).toBe(true);
  expect((await archives.enqueue('orders.send', { number: 1 })).created).toBe(true);
  expect((await archives.enqueue('orders.archive', { number: 1 })).created).toBe(true);
});

test('a job is declared once', () => {
  const registry = registryOf();

  registry.handle([send.handle(done)]);
  expect(() => {
    registry.handle([archive.handle(done), send.handle(done)]);
  }).toThrow('The job orders.send is declared twice.');
});

test('a wrong name is refused, for a service and for a handler', () => {
  const wrong = job('send', Order);

  expect(() => registryOf().queue([wrong])).toThrow('"send" is no name of a job');
  expect(() => {
    registryOf().handle([wrong.handle(done)]);
  }).toThrow('"send" is no name of a job');
});

test('two jobs never share a name: the handler reads what the service stores', () => {
  const other = job('orders.send', z.object({ email: z.string() }));
  const queued = registryOf();
  const handled = registryOf();

  queued.queue([send]);
  handled.handle([send.handle(done)]);
  expect(() => {
    queued.handle([other.handle(done)]);
  }).toThrow('Two jobs have the name orders.send');
  expect(() => handled.queue([other])).toThrow('Two jobs have the name orders.send');
  expect(() => registryOf().queue([send, other])).toThrow('Two jobs have the name orders.send');
});

test('a job that no handler does stops the start', async () => {
  const registry = registryOf(await databaseWithJobs());

  registry.handle([archive.handle(done)]);
  registry.queue([archive, send]);
  await expect(registry.check()).rejects.toThrow(
    'The job orders.send has no handler: write it in the jobs of its domain, such as src/orders/order.jobs.ts.',
  );
  registry.handle([send.handle(done)]);
  await expect(registry.check()).resolves.toBeUndefined();
});

test('a schedule needs the handler of its job, before it or after', async () => {
  const cancel = job('orders.cancel_unpaid', ScheduledRun);
  const registry = registryOf(await databaseWithJobs());

  registry.handle([schedule(cancel, '0 3 * * *')]);
  await expect(registry.check()).rejects.toThrow('The job orders.cancel_unpaid has no handler');
  registry.handle([cancel.handle(done)]);
  await expect(registry.check()).resolves.toBeUndefined();
});

test('a job has one schedule, that is well written, and one schema', () => {
  const cancel = job('orders.cancel_unpaid', ScheduledRun);
  const twice = [schedule(cancel, '0 3 * * *'), schedule(cancel, '0 4 * * *')];

  expect(() => {
    registryOf().handle(twice);
  }).toThrow('The job orders.cancel_unpaid has two schedules.');
  expect(() => {
    registryOf().handle([schedule(cancel, '0 3 * *')]);
  }).toThrow('The schedule of orders.cancel_unpaid is wrong. The cron "0 3 * *" is not five fields');
  expect(() => {
    registryOf().handle([cancel.handle(done), schedule(job(cancel.name, ScheduledRun), '0 3 * * *')]);
  }).toThrow('Two jobs have the name orders.cancel_unpaid');
});

test('a worker needs a handler', async () => {
  const registry = registryOf(await databaseWithJobs());

  expect(() => registry.worker()).toThrow('No job has a handler: write those of a domain in its order.jobs.ts');
  registry.handle([send.handle(done)]);
  await registry.queue([send]).enqueue('orders.send', { number: 1 });
  expect(await registry.worker().runDue()).toBe(1);
});

test('the tables are needed once a job is declared', async () => {
  const registry = registryOf();

  await expect(registry.check()).resolves.toBeUndefined();
  registry.handle([send.handle(done)]);
  await expect(registry.check()).rejects.toThrow(
    'The job orders.send needs the tables orbel_jobs, orbel_job_schedules, orbel_job_workers: ' +
      'npx orbel make migration jobs, then npx orbel migrate.',
  );
});

test.each(['orbel_jobs', 'orbel_job_schedules', 'orbel_job_workers'])('each table is needed: %s', async (table) => {
  const database = await databaseWithJobs();
  const registry = registryOf(database);

  registry.handle([send.handle(done)]);
  await expect(registry.check()).resolves.toBeUndefined();
  await sql`DROP TABLE ${sql.table(table)}`.execute(database.queries);
  await expect(registry.check()).rejects.toThrow('orbel make migration jobs');
});
