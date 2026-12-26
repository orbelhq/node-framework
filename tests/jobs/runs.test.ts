import { beforeEach, expect, test } from 'bun:test';
import { sql } from 'kysely';

import { type NewJob, JobQueue } from '../../src/jobs/queue.ts';
import { type DueJob, JobRuns } from '../../src/jobs/runs.ts';
import { FaultyDatabase } from './faulty.ts';

let faulty = await FaultyDatabase.create();
let queue = new JobQueue(faulty.database);
const names = ['low', 'first', 'second', 'later', 'high', 'send'].map((verb) => `orders.${verb}`);
let runs = new JobRuns(faulty.database, names);

beforeEach(async () => {
  faulty = await FaultyDatabase.create();
  queue = new JobQueue(faulty.database);
  runs = new JobRuns(faulty.database, names);
});

const send: NewJob = {
  name: 'orders.send',
  payload: '{}',
  priority: 'normal',
  maxAttempts: 10,
  retryWait: 30,
  lease: 300,
};

async function due(count = 1): Promise<DueJob> {
  const [job] = (await runs.find(count)).jobs;

  if (job === undefined) {
    throw new Error('No job is due.');
  }

  return job;
}

async function rows(): Promise<readonly Readonly<Record<string, unknown>>[]> {
  const { rows: found } = await sql<Record<string, unknown>>`SELECT * FROM orbel_jobs`.execute(faulty.database.queries);

  return found;
}

test('the jobs that are due are those of the highest priority, the oldest first', async () => {
  const later = Date.now() + 60_000;

  await queue.add({ ...send, name: 'orders.low', priority: 'low', at: 1 });
  await queue.add({ ...send, name: 'orders.second', at: 3 });
  await queue.add({ ...send, name: 'orders.first', at: 2 });
  await queue.add({ ...send, name: 'orders.later', at: later });
  await queue.add({ ...send, name: 'orders.high', priority: 'high', at: later });

  expect((await runs.find(32)).jobs.map(({ name }) => name)).toEqual(['orders.first', 'orders.second']);
  expect((await runs.find(1)).jobs.map(({ name }) => name)).toEqual(['orders.first']);
});

test('without a job that is due, the wait is the one of the next, whatever its priority', async () => {
  expect(await runs.find(1)).toMatchObject({ jobs: [], wait: Infinity });
  await queue.add({ ...send, at: Date.now() + 90_000 });
  await queue.add({ ...send, priority: 'low', at: Date.now() + 60_000 });

  const { wait } = await runs.find(1);

  expect(wait).toBeGreaterThan(50_000);
  expect(wait).toBeLessThanOrEqual(60_000);
});

test('the jobs of another release are passed over, however many come first', async () => {
  for (let number = 0; number < 40; number += 1) {
    await queue.add({ ...send, name: 'orders.new', priority: 'high', at: 1 });
  }

  expect(await runs.find(32)).toMatchObject({ jobs: [], wait: Infinity });
  await queue.add({ ...send, priority: 'low', at: 2 });
  expect((await runs.find(1)).jobs).toMatchObject([{ name: 'orders.send' }]);
});

test('of two workers that found a job, one takes it, for its lease', async () => {
  await queue.add({ ...send, payload: '{"number":7}' });

  const job = await due();
  const taken = await runs.take(job);

  expect(taken).toMatchObject({ attempt: 1, payload: '{"number":7}' });
  expect(await new JobRuns(faulty.database, names).take(job)).toBeUndefined();

  const [row = {}] = await rows();

  expect(row).toMatchObject({ state: 'running', attempts: 1, lease_id: taken?.leaseId });
  expect(Number(row['available_at']) - Date.now()).toBeGreaterThan(299_000);
});

test('a job that moved since it was found is not taken, nor dropped', async () => {
  await queue.add(send);

  const job = await due();

  await sql`UPDATE orbel_jobs SET available_at = ${Date.now() + 60_000}`.execute(faulty.database.queries);
  expect(await runs.take(job)).toBeUndefined();
  expect(await runs.drop(job, 'the job expired')).toBe(false);
  expect(await rows()).toMatchObject([{ state: 'queued', last_error: null }]);
});

test('a job that another worker took meanwhile is neither ended nor failed by the first one', async () => {
  await queue.add(send);

  const first = await runs.take(await due());

  await sql`UPDATE orbel_jobs SET available_at = 0`.execute(faulty.database.queries);

  const second = await runs.take(await due());

  if (first === undefined || second === undefined) {
    throw new Error('Both take the job.');
  }

  expect([await runs.end(first), await runs.fail(first, 'late')]).toEqual([false, undefined]);
  expect(await rows()).toMatchObject([{ state: 'running', attempts: 2, last_error: null }]);
  expect(await runs.end(second)).toBe(true);
  expect(await rows()).toEqual([]);
});

test.each(['40P01', '40001'])('a transaction that a deadlock undid, %s, runs again', async (code) => {
  const undone = { query: 'insert into "orbel_job_workers"', error: Object.assign(new Error('deadlock'), { code }) };

  await queue.add(send);

  const job = await due();

  faulty.faults.push(undone, undone);
  expect(await runs.take(job)).toMatchObject({ attempt: 1 });
  expect(await rows()).toMatchObject([{ attempts: 1 }]);
});

test('another error is the one of the caller', async () => {
  await queue.add(send);

  const job = await due();

  faulty.faults.push({ query: 'update "orbel_jobs"', error: new Error('no such column') });
  await expect(runs.take(job)).rejects.toThrow('no such column');
});
