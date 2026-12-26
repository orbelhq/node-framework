import { beforeEach, expect, test } from 'bun:test';
import { sql } from 'kysely';

import { Database } from '../../src/database/index.ts';
import { JobBoard } from '../../src/jobs/board.ts';
import { JobQueue } from '../../src/jobs/queue.ts';
import { databaseWithJobs } from './tables.ts';

let database = new Database('sqlite::memory:');
let board = new JobBoard(database, ['orders.send']);

beforeEach(async () => {
  database = await databaseWithJobs();
  board = new JobBoard(database, ['orders.send']);
});

/** Stores a job in this state, which was recorded at this time. */
async function add(state = 'failed', createdAt = 0, name = 'orders.send'): Promise<string> {
  const { id } = await new JobQueue(database).add({
    name,
    payload: '{}',
    priority: 'normal',
    maxAttempts: 2,
    retryWait: 30,
    lease: 300,
    key: `order:${String(createdAt)}`,
  });
  const time = state === 'failed' ? null : Date.now() + 60_000;

  await sql`UPDATE orbel_jobs SET state = ${state}, created_at = ${createdAt}, attempts = 2, last_error = 'no paper',
    expires_at = 1, available_at = ${time} WHERE id = ${id}`.execute(database.queries);

  return id;
}

async function rows(): Promise<readonly Readonly<Record<string, unknown>>[]> {
  return (await sql<Record<string, unknown>>`SELECT * FROM orbel_jobs`.execute(database.queries)).rows;
}

async function addWorkers(count: number, expectedBy: number): Promise<void> {
  for (let number = 0; number < count; number += 1) {
    const id = `${String(expectedBy)}-${String(number)}`;

    await sql`INSERT INTO orbel_job_workers VALUES (${id}, 1, ${number}, ${expectedBy})`.execute(database.queries);
  }
}

test('without a job, nothing is late', async () => {
  await board.check();
  expect(await board.status()).toEqual({
    queued: 0,
    running: 0,
    failed: 0,
    oldest_late_ms: null,
    workers: [],
    failures: [],
    schedules: [],
    undeclared: [],
  });
});

test('the jobs are counted by state, and those of later are not late', async () => {
  await add('queued', 1);
  await add('queued', 2);
  await add('running', 3);
  await add('failed', 4);
  expect(await board.status()).toMatchObject({ queued: 2, running: 1, failed: 1, oldest_late_ms: null });
});

test.each(['queued', 'running'])('a job that is %s and whose time is past is late', async (state) => {
  await add(state);
  await sql`UPDATE orbel_jobs SET available_at = ${Date.now() - 5000}`.execute(database.queries);

  const { oldest_late_ms: age } = await board.status();

  expect(age).toBeGreaterThanOrEqual(5000);
  expect(age).toBeLessThan(15_000);
});

test('the failed jobs come with their error, the last recorded first, 100 at most', async () => {
  const ids: string[] = [];

  for (let time = 1; time <= 101; time += 1) {
    ids.unshift(await add('failed', time));
  }

  const { failed, failures } = await board.status();

  expect(failed).toBe(101);
  expect(failures.map(({ id }) => id)).toEqual(ids.slice(0, 100));
  expect(failures[0]).toEqual({
    id: String(ids[0]),
    name: 'orders.send',
    attempts: 2,
    created_at: 101,
    last_error: 'no paper',
  });
});

test('a worker is late once its next sign is due, and those seen last come first, 100 at most', async () => {
  const later = Date.now() + 60_000;

  await addWorkers(101, later);
  await sql`UPDATE orbel_job_workers SET expected_by = 1 WHERE seen_at = 100`.execute(database.queries);

  const { workers } = await board.status();

  expect(workers).toHaveLength(100);
  expect(workers.slice(0, 2)).toEqual([
    { id: `${String(later)}-100`, started_at: 1, seen_at: 100, late: true },
    { id: `${String(later)}-99`, started_at: 1, seen_at: 99, late: false },
  ]);
});

test('a regular job is late once its time is over for more than a minute', async () => {
  const now = Date.now();
  const times = { 'orders.soon': now + 60_000, 'orders.due': now - 30_000, 'orders.alone': now - 61_000 };

  for (const [name, time] of Object.entries(times)) {
    await sql`INSERT INTO orbel_job_schedules VALUES (${name}, '0 3 * * *', 'UTC', ${time})`.execute(database.queries);
  }

  const row = { cron: '0 3 * * *', time_zone: 'UTC' };

  expect((await board.status()).schedules).toEqual([
    { name: 'orders.alone', ...row, next_at: times['orders.alone'], late: true },
    { name: 'orders.due', ...row, next_at: times['orders.due'], late: false },
    { name: 'orders.soon', ...row, next_at: times['orders.soon'], late: false },
  ]);
});

test('the jobs that wait for a handler are counted by name, 100 names at most', async () => {
  await add('queued', 1);
  await add('queued', 1, 'orders.new');
  await add('running', 2, 'orders.new');
  await add('failed', 3, 'orders.new');
  await add('failed', 4, 'orders.old');
  expect((await board.status()).undeclared).toEqual([{ name: 'orders.new', jobs: 2 }]);

  for (let number = 100; number <= 200; number += 1) {
    await add('queued', 1, `orders.a${String(number)}`);
  }

  const names = (await board.status()).undeclared.map(({ name }) => name);

  expect([names.length, names[0], names.at(-1)]).toEqual([100, 'orders.a100', 'orders.a199']);
});

test('a failed job that is retried has all of its attempts, now and without an end', async () => {
  const [id, other] = [await add('failed', 1), await add('failed', 2)];
  const before = Date.now();

  await board.retry(id);

  const retried = (await rows()).find((row) => row['id'] === id);

  expect(retried).toMatchObject({ state: 'queued', attempts: 0, expires_at: null, last_error: 'no paper' });
  expect(retried?.['available_at']).toBeGreaterThanOrEqual(before);
  expect((await rows()).find((row) => row['id'] === other)).toMatchObject({ state: 'failed', attempts: 2 });
});

test('a failed job is deleted alone', async () => {
  const [id, other] = [await add('failed', 1), await add('failed', 2)];

  await board.delete(id);
  expect(await rows()).toMatchObject([{ id: other }]);
});

test.each(['queued', 'running'])('a job that is %s is neither retried nor deleted', async (state) => {
  const id = await add(state);
  const before = await rows();
  const reason = `Nothing changed for the id "${id}": the job is ${state}, and only a failed one changes.`;

  await expect(board.retry(id)).rejects.toThrow(reason);
  await expect(board.delete(id)).rejects.toThrow(reason);
  expect(await rows()).toEqual(before);
});

test('an id that no job has is an error', async () => {
  await expect(board.retry('gone')).rejects.toThrow('Nothing changed for the id "gone": there is no job.');
});
