import { setTimeout } from 'node:timers/promises';
import { beforeEach, expect, spyOn, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { declaredJob, type HandledJob, job } from '../../src/jobs/job.ts';
import { JobQueue, type NewJob } from '../../src/jobs/queue.ts';
import { JobRuns } from '../../src/jobs/runs.ts';
import { jobsTables } from '../../src/jobs/table.ts';
import { JobWorker } from '../../src/jobs/worker.ts';
import { createConfig } from '../../src/config/index.ts';
import { Log } from '../../src/log/index.ts';
import { messagesOf, readLine } from '../log/lines.ts';
import { FaultyDatabase, outage } from './faulty.ts';

const Order = z.object({ number: z.int(), copies: z.int().default(1) });
const send = job('orders.send', Order);
const lines: string[] = [];
const seen: unknown[] = [];

let faulty = await FaultyDatabase.create();

beforeEach(async () => {
  faulty = await FaultyDatabase.create();
  lines.length = 0;
  seen.length = 0;
});

const outageMessage = 'the database does not answer the worker';

function workerOf(run: HandledJob['run']): JobWorker {
  const logger = new Log(createConfig({ writeLog: (line) => lines.push(line) }));
  const handlers = new Map([[send.name, { job: declaredJob(send), run }]]);

  return new JobWorker({ database: faulty.database, handlers, schedules: [], pollInterval: 10, logger });
}

function note(payload: unknown): void {
  seen.push(payload);
}

function fail(): never {
  throw new Error('no paper');
}

async function add(options: Partial<NewJob> = {}): Promise<string> {
  const { id } = await new JobQueue(faulty.database).add({
    name: send.name,
    payload: '{"number":7}',
    priority: 'normal',
    maxAttempts: 10,
    retryWait: 30,
    lease: 300,
    ...options,
  });

  return id;
}

async function rows(table = 'orbel_jobs'): Promise<readonly Readonly<Record<string, unknown>>[]> {
  const found = await sql<Record<string, unknown>>`SELECT * FROM ${sql.table(table)}`.execute(faulty.database.queries);

  return found.rows;
}

// The time of every job has come, that of a lease or of the next attempt too.
async function passTime(): Promise<void> {
  await sql`UPDATE orbel_jobs SET available_at = 0 WHERE available_at IS NOT NULL`.execute(faulty.database.queries);
}

/** Has a worker run until a condition holds, then stops it. */
async function runUntil(worker: JobWorker, isOver: () => boolean): Promise<void> {
  const stopping = new AbortController();
  const running = worker.run(stopping.signal);

  while (!isOver()) await setTimeout(5);

  stopping.abort();
  await running;
}

test('a job gets its payload, its id and its attempt, then its row is gone', async () => {
  const id = await add();

  expect(await workerOf((...given) => seen.push(given)).runDue()).toBe(1);
  expect(seen).toEqual([
    [
      { number: 7, copies: 1 },
      { id, attempt: 1, complete: expect.any(Function) as unknown },
    ],
  ]);
  expect([await rows(), await rows('orbel_job_workers')]).toEqual([[], []]);
  expect(lines[0]).toMatch(/"milliseconds":\d+/);
  expect(lines.map(readLine)).toMatchObject([
    { level: 'info', message: 'job done', fields: { job: 'orders.send', job_id: id, attempt: 1 } },
  ]);
});

test('a job that fails waits, and its next attempt says its number', async () => {
  const id = await add();
  const now = Date.now();

  await expect(workerOf(fail).runDue()).rejects.toThrow('The job orders.send failed: no paper');
  expect(await rows('orbel_job_workers')).toEqual([]);

  const [row = {}] = await rows();

  expect(row).toMatchObject({ state: 'queued', attempts: 1, lease_id: null, last_error: 'no paper' });
  expect(Number(row['available_at']) - now).toBeGreaterThanOrEqual(30_000);
  expect(lines.map(readLine)).toMatchObject([
    { level: 'warning', message: 'job failed, and will run again', fields: { job_id: id, attempt: 1 } },
  ]);

  await passTime();
  await workerOf((_payload, running) => seen.push([running.id, running.attempt])).runDue();
  expect(seen).toEqual([[id, 2]]);
});

test('a job without an attempt left has failed, and stays there', async () => {
  await add({ maxAttempts: 1 });
  await expect(workerOf(fail).runDue()).rejects.toThrow('no paper');
  expect(await workerOf(note).runDue()).toBe(0);
  expect(await rows()).toMatchObject([{ state: 'failed', available_at: null, last_error: 'no paper' }]);
  expect(lines.map(readLine)).toMatchObject([
    { level: 'error', message: 'job failed for good', origin: 'product', error: { type: 'Error' } },
  ]);
});

test.each([
  [{ payload: '{"number":"secret"}' }, 'The payload of orders.send does not follow its schema: number (invalid_type).'],
  [{ payload: 'secret' }, 'The payload of orders.send is no JSON.'],
])('a job that the worker cannot run, %j, is a failure like another', async (options, reason) => {
  await add(options);
  await expect(workerOf(note).runDue()).rejects.toThrow(reason);
  expect(await rows()).toMatchObject([{ state: 'queued', attempts: 1, last_error: reason }]);
  expect(seen).toEqual([]);
});

test.each([{ maxAttempts: 1 }, { maxAttempts: 10 }, { at: 1, expiresAt: 2 }])(
  'a job that the worker does not declare stays as it is, %j',
  async (options) => {
    await add({ name: 'orders.other', ...options });
    await sql`UPDATE orbel_jobs SET state = 'running', attempts = 1, lease_id = 'gone', available_at = 1`.execute(
      faulty.database.queries,
    );

    const before = await rows();

    await add();
    await add({ name: 'orders.other', priority: 'high', ...options });
    expect(await workerOf(note).runDue()).toBe(1);
    expect(await rows()).toMatchObject([...before, { state: 'queued', attempts: 0, last_error: null }]);
    expect(lines.map(readLine)).toMatchObject([{ message: 'job done', fields: { job: 'orders.send' } }]);
  },
);

test('a worker sleeps although a job of another release is late', async () => {
  await add({ name: 'orders.other', at: 1 });

  const find = spyOn(JobRuns.prototype, 'find');
  const started = performance.now();

  await runUntil(workerOf(note), () => performance.now() - started > 100);
  // Every 10 ms, and not without a pause.
  expect(find.mock.calls.length).toBeLessThan(15);
  find.mockRestore();
});

test('a name that only the database takes for a declared one is a failure', async () => {
  const table = jobsTables(faulty.database.driver).replace('name VARCHAR(100)', 'name VARCHAR(100) COLLATE NOCASE');

  await sql`DROP TABLE orbel_jobs`.execute(faulty.database.queries);
  await sql.raw(table.slice(0, table.indexOf(';'))).execute(faulty.database.queries);
  await sql`CREATE UNIQUE INDEX by_key ON orbel_jobs (name, unique_key)`.execute(faulty.database.queries);
  await add({ name: 'ORDERS.SEND' });
  await expect(workerOf(note).runDue()).rejects.toThrow('No handler of this worker does the job ORDERS.SEND.');
  expect(await rows()).toMatchObject([{ state: 'queued', attempts: 1 }]);
});

test('a job whose lease ended runs again, until its last attempt', async () => {
  const id = await add({ maxAttempts: 2 });

  await sql`UPDATE orbel_jobs SET state = 'running', attempts = 1, lease_id = 'gone', available_at = 0`.execute(
    faulty.database.queries,
  );
  await workerOf((_payload, { attempt }) => seen.push(attempt)).runDue();
  expect(seen).toEqual([2]);

  await add({ maxAttempts: 2 });
  await sql`UPDATE orbel_jobs SET state = 'running', attempts = 2, lease_id = 'gone', available_at = 0`.execute(
    faulty.database.queries,
  );
  expect(await workerOf(note).runDue()).toBe(0);
  expect(await rows()).toMatchObject([{ state: 'failed', attempts: 2, last_error: 'the lease ended', lease_id: null }]);
  expect(readLine(lines.at(-1))).toMatchObject({ level: 'error', fields: { reason: 'the lease ended', attempt: 2 } });
  expect(readLine(lines[0])).toMatchObject({ fields: { job_id: id } });
});

test('a job that expired does not run', async () => {
  await add({ at: 1, expiresAt: 2 });
  expect(await workerOf(note).runDue()).toBe(0);
  expect(await rows()).toMatchObject([{ state: 'failed', attempts: 0, last_error: 'the job expired' }]);
});

test('two workers run each job once', async () => {
  const numbers = Array.from({ length: 20 }, (_none, number) => number);

  for (const number of numbers) {
    await add({ payload: JSON.stringify({ number }) });
  }

  const counts = await Promise.all([workerOf(note).runDue(), workerOf(note).runDue()]);
  const done = seen.map((payload) => (payload as z.infer<typeof Order>).number);

  expect(counts.reduce((sum, count) => sum + count)).toBe(20);
  expect(done.toSorted((one, other) => one - other)).toEqual(numbers);
});

test('a worker whose lease ended leaves the job to the other one, and says it', async () => {
  await add();
  await workerOf(async () => {
    await sql`UPDATE orbel_jobs SET lease_id = 'other'`.execute(faulty.database.queries);
  }).runDue();
  expect(await rows()).toMatchObject([{ state: 'running', lease_id: 'other' }]);
  expect(lines.map(readLine)).toMatchObject([
    { level: 'warning', message: 'the lease of a job ended before its work' },
  ]);
});

test('a worker waits for the jobs, gives its sign, and stops when it is asked', async () => {
  let signs: readonly unknown[] = [];
  const worker = workerOf(async (payload) => {
    signs = await rows('orbel_job_workers');
    note(payload);
  });
  const running = runUntil(worker, () => seen.length > 0);

  await setTimeout(30);
  await add();
  await running;
  expect(signs).toHaveLength(1);
  expect([await rows(), await rows('orbel_job_workers')]).toEqual([[], []]);
});

test('a worker that is asked to stop ends its job, and takes no other', async () => {
  const stopping = new AbortController();

  await add();
  await add();
  await workerOf(async (payload) => {
    stopping.abort();
    await setTimeout(20);
    note(payload);
  }).run(stopping.signal);
  expect(seen).toHaveLength(1);
  expect(await rows()).toHaveLength(1);
});

test('a database that does not answer is asked again, and the job runs once', async () => {
  await add();
  faulty.faults.push(
    { query: 'delete from "orbel_job_workers"', error: outage('busy') },
    { query: 'update "orbel_jobs"', error: outage('busy') },
  );
  await runUntil(workerOf(note), () => lines.some((line) => line.includes('job done')));
  expect([seen.length, ...messagesOf(lines)]).toEqual([1, outageMessage, outageMessage, 'job done']);
});

test('after the work, only its end is written again', async () => {
  await add();
  faulty.faults.push({ query: 'delete from "orbel_jobs"', error: outage('busy') });
  await workerOf(note).runDue();
  expect(seen).toHaveLength(1);
  expect(await rows()).toEqual([]);
});

test('an end that was written before the connection was lost is no lease that ended', async () => {
  await add();
  await workerOf((payload) => {
    note(payload);
    faulty.faults.push({ query: 'commit', error: outage('lost'), isAfter: true });
  }).runDue();
  expect([seen.length, await rows()]).toEqual([1, []]);
  expect(lines.filter((line) => line.includes('the lease of a job'))).toEqual([]);
});

test('an end that cannot be written until the lease ends is left to the next worker', async () => {
  await add({ lease: 1 });
  faulty.faults.push({ query: 'delete from "orbel_jobs"', error: outage('busy') });
  await workerOf(note).runDue();
  expect(await rows()).toMatchObject([{ state: 'running', attempts: 1 }]);
  await passTime();
  await workerOf(note).runDue();
  expect([seen.length, await rows()]).toEqual([2, []]);
});

test('an error that is no outage ends the worker', async () => {
  await sql`DROP TABLE orbel_jobs`.execute(faulty.database.queries);
  await expect(workerOf(note).run(new AbortController().signal)).rejects.toThrow('no such table');
});
