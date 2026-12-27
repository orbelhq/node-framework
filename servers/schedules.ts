// The regular jobs on a real server, PostgreSQL or MySQL, that DATABASE_URL names.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sql } from 'kysely';

import { App } from '@orbel/framework';
import { Database } from '@orbel/framework/database';
import { job, schedule, ScheduledRun } from '@orbel/framework/jobs';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { runJobs, testConfig } from '@orbel/framework/testing';

import { jobsTables } from '../src/jobs/index.ts';

// Its own database: the other files of this folder run at the same time, and use the same tables.
const databaseUrl = new URL(String(process.env['DATABASE_URL']));
const own = `${databaseUrl.pathname.slice(1)}_schedules`;
const shared = new Database(databaseUrl.href, [postgres, mysql]);

await sql`DROP DATABASE IF EXISTS ${sql.id(own)}`.execute(shared.queries);
await sql`CREATE DATABASE ${sql.id(own)}`.execute(shared.queries);
databaseUrl.pathname = own;

const cancel = job('orders.cancel_unpaid', ScheduledRun);
const planned: number[] = [];

function newApp(cron: string): App {
  const settings = { databaseUrl: databaseUrl.href, databaseMaxConnections: 2, logLevel: 'error' as const };

  return new App(testConfig(settings), [postgres, mysql]).jobs(() => [
    cancel.handle(({ scheduled_at: time }) => planned.push(time)),
    schedule(cancel, cron, { timeZone: 'Europe/Paris' }),
  ]);
}

const app = newApp('0 3 * * *');
const { queries, driver } = app.database;

for (const statement of jobsTables(driver).trim().split(/;\s*/).filter(Boolean)) {
  await sql.raw(statement).execute(queries);
}

async function rows(): Promise<readonly Readonly<Record<string, unknown>>[]> {
  return (await sql<Record<string, unknown>>`SELECT * FROM orbel_job_schedules`.execute(queries)).rows;
}

await test('workers that start at once add one row, whose next time is to come', async () => {
  const apps = Array.from({ length: 8 }, () => newApp('0 3 * * *'));

  await Promise.all(apps.map(runJobs));
  assert.deepEqual(planned, []);

  const [row = {}, ...others] = await rows();

  assert.deepEqual([others.length, row['cron'], row['time_zone']], [0, '0 3 * * *', 'Europe/Paris']);
  assert.ok(Number(row['next_at']) > Date.now());
  await Promise.all(apps.map((one) => one.close()));
});

await test('the status shows the row, with its time as a number', async () => {
  const { schedules } = await app.board().status();
  const [{ next_at: next } = {}] = await rows();

  assert.deepEqual(schedules, [
    { name: cancel.name, cron: '0 3 * * *', time_zone: 'Europe/Paris', next_at: Number(next), late: false },
  ]);
});

await test('of several workers, one records each run', async () => {
  const apps = Array.from({ length: 8 }, () => newApp('0 3 * * *'));

  for (const round of Array.from({ length: 25 }).keys()) {
    await sql`UPDATE orbel_job_schedules SET next_at = ${round}`.execute(queries);
    await Promise.all(apps.map(runJobs));
    assert.equal(planned.length, round + 1);
  }

  assert.equal((await sql`SELECT id FROM orbel_jobs`.execute(queries)).rows.length, 0);
  await Promise.all(apps.map((one) => one.close()));
});

await test('two releases that start at once leave the values of one, and the next start gives its own', async () => {
  const [one, other] = [newApp('0 4 * * *'), newApp('0 5 * * *')];

  await Promise.all([runJobs(one), runJobs(other)]);
  assert.ok(['0 4 * * *', '0 5 * * *'].includes(String((await rows())[0]?.['cron'])));
  await runJobs(app);
  assert.equal((await rows())[0]?.['cron'], '0 3 * * *');
  await Promise.all([one.close(), other.close()]);
});

await app.close();
await shared.close();
