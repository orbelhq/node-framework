import { beforeEach, expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { declaredJob, type Job, job } from '../../src/jobs/job.ts';
import { Jobs } from '../../src/jobs/jobs.ts';
import { JobQueue } from '../../src/jobs/queue.ts';
import { createConfig } from '../../src/config/index.ts';
import { Log } from '../../src/log/index.ts';
import { readLine } from '../log/lines.ts';
import { databaseWithJobs } from './tables.ts';

const name = 'orders.send_receipt';
const receipts = declaredJob(job(name, z.object({ number: z.int() })));

const lines: string[] = [];

function jobsOf(database: Database): Jobs<Job<typeof name, { number: number }>> {
  return new Jobs<Job<typeof name, { number: number }>>({
    queue: new JobQueue(database),
    declared: new Map([[name, receipts]]),
    defaults: { maxAttempts: 4, lease: 60 },
    logger: new Log(createConfig({ writeLog: (line) => lines.push(line) })),
  });
}

let database = new Database('sqlite::memory:');
let jobs = jobsOf(database);

beforeEach(async () => {
  database = await databaseWithJobs();
  jobs = jobsOf(database);
});

async function rows(): Promise<readonly Readonly<Record<string, unknown>>[]> {
  return (await sql<Record<string, unknown>>`SELECT * FROM orbel_jobs`.execute(database.queries)).rows;
}

test('a job is enqueued with its payload, and the settings of the API', async () => {
  expect(await jobs.enqueue(name, { number: 7 })).toMatchObject({ state: 'queued', created: true });
  expect((await rows())[0]).toMatchObject({ name, payload: '{"number":7}', max_attempts: 4, lease_ms: 60_000 });
});

test('a job is enqueued with its options, or for a time', async () => {
  await jobs.enqueue(name, { number: 7 }, { maxAttempts: 1, key: 'a' });
  await jobs.enqueueAt(name, { number: 8 }, new Date(5000));

  const [first, second] = await rows();

  expect(first).toMatchObject({ max_attempts: 1, unique_key: 'a' });
  expect(second).toMatchObject({ available_at: 5000, unique_key: null });
});

// What a project without types may send.
function named(text: string): typeof name {
  return text as typeof name;
}

test('a wrong payload, option or name is refused, and nothing is stored', async () => {
  const wrong = { number: 'secret' } as unknown as { number: number };

  await expect(jobs.enqueue(name, wrong)).rejects.toThrow('does not follow its schema: number (invalid_type)');
  await expect(jobs.enqueue(name, { number: 7 }, { lease: 0 })).rejects.toThrow('The lease field');
  await expect(jobs.enqueue(named('orders.other'), { number: 7 })).rejects.toThrow(
    'The job "orders.other" is unknown to this service: give it to app.queue().',
  );
  expect(await rows()).toEqual([]);
});

test('a job that waits is moved, then cancelled, by its key', async () => {
  const later = new Date(Date.now() + 60_000);

  await jobs.enqueue(name, { number: 7 }, { key: 'a' });
  expect(await jobs.reschedule(name, 'a', later)).toBe('rescheduled');
  expect((await rows())[0]).toMatchObject({ available_at: later.getTime() });
  expect(await jobs.cancel(name, 'a')).toBe('cancelled');
});

test('the log says that a job was cancelled, without its key, and nothing when none was', async () => {
  lines.length = 0;
  await jobs.enqueue(name, { number: 7 }, { key: 'ada' });
  await jobs.cancel(name, 'ada');
  await jobs.cancel(name, 'ada');

  expect(lines).toHaveLength(1);
  expect(readLine(lines[0])).toMatchObject({ level: 'info', message: 'job cancelled', fields: { job: name } });
  expect(lines[0]).not.toContain('ada');
});

test('a key that no job may have finds none', async () => {
  expect(await jobs.cancel(name, 'é\0')).toBe('not_found');
  expect(await jobs.reschedule(name, '', new Date())).toBe('not_found');
});

test('a job is not moved to an invalid date', async () => {
  await expect(jobs.reschedule(name, 'a', new Date('never'))).rejects.toThrow('The time field');
});
