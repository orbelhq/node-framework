import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { job } from '../../src/jobs/job.ts';
import { JobRegistry } from '../../src/jobs/registry.ts';
import { databaseWithJobs } from './tables.ts';

const defaults = { maxAttempts: 10, lease: 300 };
const Order = z.object({ number: z.int() });
const send = job('orders.send', Order, () => undefined);
const archive = job('orders.archive', Order, () => undefined);

test('each declaration enqueues its jobs', async () => {
  const registry = new JobRegistry(await databaseWithJobs(), defaults);
  const orders = registry.add([send]);
  const archives = registry.add([archive]);

  expect((await orders.enqueue('orders.send', { number: 1 })).created).toBe(true);
  expect((await archives.enqueue('orders.archive', { number: 1 })).created).toBe(true);
});

test('a name is declared once', () => {
  const registry = new JobRegistry(new Database('sqlite::memory:'), defaults);

  registry.add([send]);
  expect(() => registry.add([archive, send])).toThrow('The job orders.send is declared twice.');
  expect(() => registry.add([{ ...send, name: 'send' }])).toThrow('"send" is no name of a job');
});

test('the tables are needed once a job is declared', async () => {
  const registry = new JobRegistry(new Database('sqlite::memory:'), defaults);

  await expect(registry.check()).resolves.toBeUndefined();
  registry.add([send]);
  await expect(registry.check()).rejects.toThrow(
    'The job orders.send needs the tables orbel_jobs, orbel_job_schedules, orbel_job_workers: ' +
      'npx orbel make migration jobs, then npx orbel migrate.',
  );
});

test.each(['orbel_jobs', 'orbel_job_schedules', 'orbel_job_workers'])('each table is needed: %s', async (table) => {
  const database = await databaseWithJobs();
  const registry = new JobRegistry(database, defaults);

  registry.add([send]);
  await expect(registry.check()).resolves.toBeUndefined();
  await sql`DROP TABLE ${sql.table(table)}`.execute(database.queries);
  await expect(registry.check()).rejects.toThrow('orbel make migration jobs');
});
