// The background jobs on a real server, PostgreSQL or MySQL, that DATABASE_URL names.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { sql } from 'kysely';
import { z } from 'zod';

import { App } from '@orbel/framework';
import { job } from '@orbel/framework/jobs';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { testConfig } from '@orbel/framework/testing';

import { jobsTables } from '../src/jobs/index.ts';

const app = new App(testConfig({ databaseUrl: String(process.env['DATABASE_URL']) }), [postgres, mysql]);
const { database } = app;
const { queries } = database;
const name = 'orders.send_receipt';
const receipt = job(name, z.object({ number: z.int() }));
const jobs = app.jobs(() => [receipt.handle(() => undefined)]).queue(receipt);

await sql`DROP TABLE IF EXISTS orbel_jobs, orbel_job_schedules, orbel_job_workers`.execute(queries);

type Row = Readonly<Record<string, unknown>>;

async function rowsOf(key: string): Promise<readonly Row[]> {
  return (await sql<Row>`SELECT * FROM orbel_jobs WHERE unique_key = ${key}`.execute(queries)).rows;
}

/** Has a job run, in the transaction that is open or alone. */
async function start(key: string): Promise<void> {
  await sql`UPDATE orbel_jobs SET state = 'running' WHERE unique_key = ${key}`.execute(database.queries);
}

function inOneMinute(): Date {
  return new Date(Date.now() + 60_000);
}

await test('the API starts once its tables are there', async () => {
  await assert.rejects(app.open(), /orbel make migration jobs/);

  // Not by a migration: the other files of this folder run at the same time, and drop the table of the migrations.
  for (const statement of jobsTables(database.driver).trim().split(/;\s*/).filter(Boolean)) {
    await sql.raw(statement).execute(queries);
  }

  await assert.doesNotReject(app.open());
});

await test('a job is stored with every value, by the clock of the server', async () => {
  const { id, state, created } = await jobs.enqueue(name, { number: 7 }, { key: 'whole' });
  const [row = {}] = await rowsOf('whole');
  const { rows } = await sql<Row>`SELECT ${sql.raw(clockOf(database.driver.name))} AS moment`.execute(queries);
  const age = Number(rows[0]?.['moment']) - Number(row['created_at']);

  assert.deepEqual([state, created, row['id'], row['payload']], ['queued', true, id, '{"number":7}']);
  assert.deepEqual([row['priority'], row['max_attempts'], Number(row['lease_ms'])], [2, 10, 300_000]);
  assert.equal(Number(row['available_at']), Number(row['created_at']));
  assert.ok(age >= -1000 && age < 60_000, `created ${String(age)} ms ago`);
});

// Another way to ask for the time than the one of the jobs.
function clockOf(server: string): string {
  return server === 'mysql' ? 'UNIX_TIMESTAMP() * 1000' : 'EXTRACT(EPOCH FROM now()) * 1000';
}

await test('a transaction that fails leaves no job, and one that ends keeps it', async () => {
  const failing = database.transaction(async () => {
    await jobs.enqueue(name, { number: 7 }, { key: 'undone' });
    throw new Error('stopped');
  });

  await assert.rejects(failing, /stopped/);
  assert.equal((await rowsOf('undone')).length, 0);
  await database.transaction(() => jobs.enqueue(name, { number: 7 }, { key: 'undone' }));
  assert.equal((await rowsOf('undone')).length, 1);
});

await test('two jobs at once with one key are one job', async () => {
  for (const key of ['twice:1', 'twice:2', 'twice:3', 'twice:4', 'twice:5']) {
    const send = () => jobs.enqueue(name, { number: 7 }, { key });
    const [first, second] = await Promise.all([send(), send()]);

    assert.deepEqual([first.created, second.created].sort(), [false, true]);
    assert.equal(first.id, second.id);
    assert.equal((await rowsOf(key)).length, 1);
  }
});

await test('of two transactions with one key, the second waits for the first, then finds its job', async () => {
  const stored = Promise.withResolvers<undefined>();
  const first = database.transaction(async () => {
    const added = await jobs.enqueue(name, { number: 7 }, { key: 'waited' });

    stored.resolve(undefined);
    await setTimeout(300);

    return added;
  });

  await stored.promise;

  const second = await jobs.enqueue(name, { number: 8 }, { key: 'waited' });

  assert.deepEqual(second, { ...(await first), created: false });
});

await test('a key tells capital letters', async () => {
  const lower = await jobs.enqueue(name, { number: 7 }, { key: 'case' });
  const upper = await jobs.enqueue(name, { number: 7 }, { key: 'CASE' });

  assert.deepEqual([lower.created, upper.created], [true, true]);
});

await test('a job that waits is moved, then cancelled', async () => {
  const later = inOneMinute();

  await jobs.enqueue(name, { number: 7 }, { key: 'moved', expiresAt: new Date(later.getTime() + 1) });
  assert.equal(await jobs.reschedule(name, 'moved', later), 'rescheduled');
  assert.equal(Number((await rowsOf('moved'))[0]?.['available_at']), later.getTime());
  // The same time again is no refusal.
  assert.equal(await jobs.reschedule(name, 'moved', later), 'rescheduled');
  assert.equal(await jobs.reschedule(name, 'moved', new Date(later.getTime() + 1)), 'expires_first');
  assert.deepEqual([await jobs.cancel(name, 'moved'), await jobs.cancel(name, 'moved')], ['cancelled', 'not_found']);
});

await test('a job that started neither moves nor is cancelled', async () => {
  await jobs.enqueue(name, { number: 7 }, { key: 'started' });
  await start('started');

  const answers = [await jobs.cancel(name, 'started'), await jobs.reschedule(name, 'started', inOneMinute())];

  assert.deepEqual(answers, ['running', 'running']);
  assert.equal((await jobs.enqueue(name, { number: 7 }, { key: 'started' })).state, 'running');
});

await test('a job that starts at the same moment is not cancelled: the answer is the state that decided', async () => {
  const started = Promise.withResolvers<undefined>();

  await jobs.enqueue(name, { number: 7 }, { key: 'raced' });

  const starting = database.transaction(async () => {
    await start('raced');
    started.resolve(undefined);
    await setTimeout(300);
  });

  await started.promise;
  assert.equal(await jobs.cancel(name, 'raced'), 'running');
  await starting;
  assert.equal((await rowsOf('raced')).length, 1);
});

await test('a job that another request stores at the same moment has no other answer than its own', async () => {
  const answers = new Set<string>();

  // The moment is short: about one time in ten, when the answer read the job that came after the write.
  for (const place of Array.from({ length: 200 }).keys()) {
    const key = `late:${String(place)}`;
    const later = inOneMinute();

    const [, moved] = await Promise.all([
      jobs.enqueue(name, { number: 7 }, { key }),
      jobs.reschedule(name, key, later),
    ]);

    answers.add(moved);
  }

  assert.equal(answers.has('expires_first'), false);
});

await app.close();
