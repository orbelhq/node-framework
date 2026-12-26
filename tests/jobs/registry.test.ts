import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { job } from '../../src/jobs/job.ts';
import { JobRegistry } from '../../src/jobs/registry.ts';
import { testConfig } from '../../src/testing/index.ts';
import { databaseWithJobs } from './tables.ts';

const settings = testConfig({ jobMaxAttempts: 10, jobLease: 300 });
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
    'The job orders.send has no handler: give it to app.jobs() in bootstrap/routes.ts.',
  );
  registry.handle([send.handle(done)]);
  await expect(registry.check()).resolves.toBeUndefined();
});

test('a worker needs a handler', async () => {
  const registry = registryOf(await databaseWithJobs());

  expect(() => registry.worker()).toThrow('No job has a handler: give those of a domain to app.jobs()');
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
