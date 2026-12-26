// The worker of the jobs on a real server, PostgreSQL or MySQL, that DATABASE_URL names.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { sql } from 'kysely';
import { z } from 'zod';

import { App, Logger } from '@orbel/framework';
import { Database } from '@orbel/framework/database';
import { job, type JobList, type RunningJob } from '@orbel/framework/jobs';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { runJobs, testConfig } from '@orbel/framework/testing';

import { writeMigration } from '../src/database/index.ts';
import { jobsTables } from '../src/jobs/index.ts';

// Its own database: the other files of this folder run at the same time, and use the same tables.
const databaseUrl = new URL(String(process.env['DATABASE_URL']));
const own = `${databaseUrl.pathname.slice(1)}_worker`;
const shared = new Database(databaseUrl.href, [postgres, mysql]);

await sql`DROP DATABASE IF EXISTS ${sql.id(own)}`.execute(shared.queries);
await sql`CREATE DATABASE ${sql.id(own)}`.execute(shared.queries);
databaseUrl.pathname = own;

const name = 'orders.send';
const send = job(name, z.object({ number: z.int() }));
const seen: number[] = [];
let work: (number: number, running: RunningJob, owner: App) => unknown = () => undefined;

function sendJobs(owner: App): JobList {
  return [
    send.handle(({ number }, running) => {
      seen.push(number);

      return work(number, running, owner);
    }),
  ];
}

function newApp(): App {
  const settings = {
    databaseUrl: databaseUrl.href,
    databaseMaxConnections: 2,
    jobPollInterval: 10,
    logger: new Logger('error'),
  };

  return new App(testConfig(settings), [postgres, mysql]).jobs(sendJobs);
}

const app = newApp();
const { queries } = app.database;
const jobs = app.queue(send);
const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

writeMigration(folder, 'create_orbel_jobs', jobsTables(app.database.driver));
await app.database.migrate(folder);

type Row = Readonly<Record<string, unknown>>;

async function rows(): Promise<readonly Row[]> {
  return (await sql<Row>`SELECT * FROM orbel_jobs`.execute(queries)).rows;
}

async function passTime(): Promise<void> {
  await sql`UPDATE orbel_jobs SET available_at = 0 WHERE available_at IS NOT NULL`.execute(queries);
}

await test('several workers run each job once, and all of them', async () => {
  const numbers = Array.from({ length: 400 }, (_none, number) => number);
  const apps = Array.from({ length: 8 }, newApp);

  await Promise.all(numbers.map((number) => jobs.enqueue(name, { number })));

  const counts = await Promise.all(apps.map(runJobs));

  assert.equal(
    counts.reduce((sum, count) => sum + count),
    400,
  );
  assert.deepEqual(
    seen.toSorted((one, other) => one - other),
    numbers,
  );
  assert.deepEqual(await rows(), []);
  await Promise.all(apps.map((one) => one.close()));
});

const added = job('orders.added', z.object({ number: z.int() }));
const done: number[] = [];

/** An API of the next release, that has a job more. */
function newRelease(): App {
  return newApp().jobs(() => [added.handle(({ number }) => done.push(number))]);
}

/** Has the workers run all that is due, then closes them. Gives how many jobs they ran. */
async function runAll(...apps: readonly App[]): Promise<number> {
  const counts = await Promise.all(apps.map(runJobs));

  await Promise.all(apps.map((one) => one.close()));

  return counts.reduce((sum, count) => sum + count);
}

await test('the workers of the old release leave the jobs of the new one, which does each once', async () => {
  const numbers = Array.from({ length: 200 }, (_none, number) => number);
  const release = newRelease();
  const options = { maxAttempts: 1, priority: 'high' } as const;

  await Promise.all(numbers.map((number) => release.queue(added).enqueue('orders.added', { number }, options)));
  await Promise.all(numbers.map((number) => jobs.enqueue(name, { number })));
  assert.equal(await runAll(newApp(), newApp(), newApp(), newApp()), 200);
  assert.deepEqual((await app.board().status()).undeclared, [{ name: 'orders.added', jobs: 200 }]);
  assert.ok((await rows()).every(({ state, attempts }) => state === 'queued' && attempts === 0));
  assert.equal(await runAll(release), 200);
  assert.deepEqual(new Set(done), new Set(numbers));
  assert.deepEqual(await rows(), []);
});

await test('a job that fails is tried again, then has failed, by the clock of the server', async () => {
  work = (_number, { attempt }) => Promise.reject(new Error(`attempt ${String(attempt)}`));
  await jobs.enqueue(name, { number: 1 }, { maxAttempts: 2 });
  await assert.rejects(runJobs(app), /attempt 1/);

  const [row = {}] = await rows();
  const wait = Number(row['available_at']) - Number(row['created_at']);

  assert.deepEqual([row['state'], row['last_error'], row['lease_id']], ['queued', 'attempt 1', null]);
  assert.ok(wait >= 30_000 && wait < 60_000, `It waits ${String(wait)} ms.`);
  await passTime();
  await assert.rejects(runJobs(app), /attempt 2/);

  const [failed = {}] = await rows();

  assert.deepEqual([failed['state'], failed['available_at'], failed['attempts']], ['failed', null, 2]);
});

await test('a failed job is shown, with its times as numbers', async () => {
  const board = app.board();
  const { failures, ...status } = await board.status();
  const [row = {}] = await rows();

  assert.deepEqual(status, {
    queued: 0,
    running: 0,
    failed: 1,
    oldest_late_ms: null,
    workers: [],
    schedules: [],
    undeclared: [],
  });
  assert.deepEqual(failures, [
    { id: row['id'], name, attempts: 2, created_at: Number(row['created_at']), last_error: 'attempt 2' },
  ]);
});

await test('a failed job runs again when it is retried, and is deleted', async () => {
  const board = app.board();
  const id = String((await rows())[0]?.['id']);

  await board.retry(id);
  await passTime();
  assert.ok(Number((await board.status()).oldest_late_ms) > 1_767_225_600_000);
  await assert.rejects(board.delete(id), /the job is queued/);
  await assert.rejects(runJobs(app), /attempt 1/);
  await sql`UPDATE orbel_jobs SET state = 'failed', available_at = NULL`.execute(queries);
  await board.delete(id);
  assert.deepEqual(await rows(), []);
});

async function receipts(): Promise<number> {
  return (await sql`SELECT number FROM receipts`.execute(queries)).rows.length;
}

const engine = app.database.driver.name === 'mysql' ? 'ENGINE=InnoDB' : '';
const lapsed = Promise.withResolvers<undefined>();
const isDone = Promise.withResolvers<undefined>();

async function writeReceipt(number: number, { attempt, complete }: RunningJob, { database }: App): Promise<void> {
  if (attempt === 1) {
    await passTime();
    lapsed.resolve(undefined);
    await isDone.promise;
  }

  await complete(() => sql`INSERT INTO receipts VALUES (${number})`.execute(database.queries));
}

await test('a job that two workers run, as its lease ended, has its effect once', async () => {
  const other = newApp();

  await sql`CREATE TABLE receipts (number INTEGER) ${sql.raw(engine)}`.execute(queries);
  work = writeReceipt;
  await jobs.enqueue(name, { number: 1 });

  const first = assert.rejects(runJobs(app), /The lease of the job orders\.send ended/);

  await lapsed.promise;
  assert.equal(await runJobs(other), 1);
  isDone.resolve(undefined);
  await first;
  assert.deepEqual([await receipts(), await rows()], [1, []]);
  await other.close();
});

const others =
  app.database.driver.name === 'mysql'
    ? sql<{ id: number }>`SELECT id FROM information_schema.processlist WHERE db = ${own}`
    : sql<{ id: number }>`SELECT pid AS id FROM pg_stat_activity WHERE datname = ${own}`;

/** Cuts every connection to the database of these tests, as a server that restarts does. */
async function cutConnections(): Promise<void> {
  for (const { id } of (await others.execute(shared.queries)).rows) {
    await (
      app.database.driver.name === 'mysql' ? sql`KILL ${sql.raw(String(id))}` : sql`SELECT pg_terminate_backend(${id})`
    ).execute(shared.queries);
  }
}

await test('a job whose connections are cut after its work ends without running again', async () => {
  seen.length = 0;
  work = cutConnections;
  await jobs.enqueue(name, { number: 1 });
  assert.equal(await runJobs(app), 1);
  assert.deepEqual([seen, await rows()], [[1], []]);
});

await shared.close();
await app.close();
