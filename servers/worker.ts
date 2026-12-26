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
import { job, type JobList } from '@orbel/framework/jobs';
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
let work: (number: number, attempt: number) => unknown = () => undefined;

function sendJobs(): JobList {
  return [
    send.handle(({ number }, { attempt }) => {
      seen.push(number);

      return work(number, attempt);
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

await test('a job that fails is tried again, then has failed, by the clock of the server', async () => {
  work = (_number, attempt) => Promise.reject(new Error(`attempt ${String(attempt)}`));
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
  await sql`DELETE FROM orbel_jobs`.execute(queries);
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
