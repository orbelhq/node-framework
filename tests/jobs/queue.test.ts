import { beforeEach, expect, test } from 'bun:test';
import { sql } from 'kysely';

import { Database, type DatabaseDriver } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { JobQueue, type NewJob } from '../../src/jobs/queue.ts';
import { createJobsTables, databaseWithJobs } from './tables.ts';

let database = new Database('sqlite::memory:');
let queue = new JobQueue(database);

beforeEach(async () => {
  database = await databaseWithJobs();
  queue = new JobQueue(database);
});

const receipt: NewJob = {
  name: 'orders.send',
  payload: '{"number":7}',
  priority: 'normal',
  maxAttempts: 10,
  retryWait: 30,
  lease: 300,
};
const held = { name: receipt.name, key: 'a' };
const keyed: NewJob = { ...receipt, key: held.key };
const uuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

type Row = Readonly<Record<string, unknown>>;

async function rows(): Promise<readonly Row[]> {
  return (await sql<Row>`SELECT * FROM orbel_jobs`.execute(database.queries)).rows;
}

async function turn(state: string): Promise<void> {
  await sql`UPDATE orbel_jobs SET state = ${state}`.execute(database.queries);
}

test('a job is stored with every value, those by default too', async () => {
  const before = Date.now();
  const added = await queue.add(receipt);
  const [row = {}] = await rows();

  expect(added).toEqual({ id: expect.stringMatching(uuid) as string, state: 'queued', created: true });
  expect(row).toEqual({
    ...{ id: added.id, name: 'orders.send', payload: '{"number":7}', unique_key: null, state: 'queued' },
    ...{ priority: 2, attempts: 0, max_attempts: 10, retry_wait_ms: 30_000, lease_ms: 300_000 },
    ...{ expires_at: null, available_at: row['created_at'], lease_id: null, last_error: null },
    created_at: row['created_at'],
  });
  expect(Number(row['created_at'])).toBeGreaterThanOrEqual(before);
  expect(Number(row['created_at'])).toBeLessThanOrEqual(Date.now());
});

test('a job is stored with the values that it gives', async () => {
  await queue.add({ ...keyed, at: 5000, expiresAt: 6000, priority: 'high' });
  await queue.add({ ...receipt, priority: 'low' });

  const [first = {}, second = {}] = await rows();

  expect(first).toMatchObject({ unique_key: 'a', available_at: 5000, expires_at: 6000, priority: 1 });
  expect(second).toMatchObject({ priority: 3 });
});

test('a job that would expire before it starts is refused, and nothing is stored', async () => {
  await expect(queue.add({ ...receipt, at: 5000, expiresAt: 5000 })).rejects.toThrow('expiresAt is not after its at');
  // Without a time, it starts now.
  await expect(queue.add({ ...receipt, expiresAt: Date.now() - 1000 })).rejects.toThrow('expiresAt is not after');
  expect(await rows()).toEqual([]);
});

test('a transaction that fails leaves no job, and one that ends keeps it', async () => {
  const failing = database.transaction(async () => {
    await queue.add(keyed);
    throw new Error('stopped');
  });

  await expect(failing).rejects.toThrow('stopped');
  expect(await rows()).toEqual([]);
  await database.transaction(() => queue.add(keyed));
  expect(await rows()).toHaveLength(1);
});

test('two jobs at once with one key are one job', async () => {
  const [first, second] = await Promise.all([queue.add(keyed), queue.add({ ...keyed, payload: '{}' })]);
  const stored = await rows();

  expect([first.created, second.created].sort()).toEqual([false, true]);
  expect(first.id).toBe(second.id);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ id: first.id, payload: '{"number":7}' });
});

test('a key belongs to a name, and tells capital letters', async () => {
  await queue.add(keyed);

  const others = [
    await queue.add({ ...keyed, name: 'orders.archive' }),
    await queue.add({ ...keyed, key: 'A' }),
    await queue.add(receipt),
    await queue.add(receipt),
  ];

  expect(others.map(({ created }) => created)).toEqual([true, true, true, true]);
});

test.each(['running', 'failed'] as const)('a job that is %s keeps its key, and no longer changes', async (state) => {
  const { id } = await queue.add(keyed);

  await turn(state);

  const [before] = await rows();

  expect(await queue.add(keyed)).toEqual({ id, state, created: false });
  expect([await queue.cancel(held), await queue.reschedule(held, Date.now() + 60_000)]).toEqual([state, state]);
  expect(await rows()).toEqual([before ?? {}]);
});

test('a queued job is cancelled once, and gives its key back', async () => {
  await queue.add(keyed);
  expect([await queue.cancel(held), await queue.cancel(held)]).toEqual(['cancelled', 'not_found']);
  expect(await rows()).toEqual([]);
  expect((await queue.add(keyed)).created).toBe(true);
});

test('a queued job is moved, and keeps its attempts', async () => {
  const later = Date.now() + 60_000;

  await queue.add(keyed);
  await sql`UPDATE orbel_jobs SET attempts = 3`.execute(database.queries);
  expect(await queue.reschedule(held, later)).toBe('rescheduled');
  expect((await rows())[0]).toMatchObject({ available_at: later, attempts: 3, state: 'queued' });
  expect(await queue.reschedule({ ...held, key: 'none' }, later)).toBe('not_found');
});

async function startsByName(): Promise<Row> {
  return Object.fromEntries((await rows()).map((row) => [String(row['name']), row['available_at']]));
}

test('a key moves and cancels the job of its name only', async () => {
  const later = Date.now() + 60_000;

  await queue.add({ ...keyed, at: 5000 });
  await queue.add({ ...keyed, name: 'orders.archive', at: 5000 });

  expect(await queue.reschedule(held, later)).toBe('rescheduled');
  expect(await startsByName()).toEqual({ 'orders.send': later, 'orders.archive': 5000 });
  expect(await queue.cancel(held)).toBe('cancelled');
  expect(await startsByName()).toEqual({ 'orders.archive': 5000 });
});

test('a job moved to the past starts now', async () => {
  const before = Date.now();

  await queue.add({ ...keyed, at: before + 60_000 });
  expect(await queue.reschedule(held, 5)).toBe('rescheduled');

  const moved = Number((await rows())[0]?.['available_at']);

  expect(moved).toBeGreaterThanOrEqual(before);
  expect(moved).toBeLessThanOrEqual(Date.now());
});

test('a job is not moved to the time when it expires, nor after it', async () => {
  const expiresAt = Date.now() + 60_000;

  await queue.add({ ...keyed, at: 5000, expiresAt });
  expect(await queue.reschedule(held, expiresAt)).toBe('expires_first');
  expect((await rows())[0]).toMatchObject({ available_at: 5000 });
  expect(await queue.reschedule(held, expiresAt - 1)).toBe('rescheduled');
});

test('a server holds the row before it changes it', async () => {
  const like: DatabaseDriver = {
    ...sqlite,
    name: 'postgres',
    schemes: ['like'],
    open: () => sqlite.open('sqlite::memory:'),
  };
  const served = new Database('like:', [like]);

  await createJobsTables(served);

  // `bun run servers` runs it on both servers: SQLite only shows that it is another statement.
  await expect(new JobQueue(served).cancel(held)).rejects.toThrow('near "for": syntax error');
});
