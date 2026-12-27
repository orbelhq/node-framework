import { beforeEach, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { z } from 'zod';

import type { Output } from '../../src/console/command.ts';
import { jobsCommands } from '../../src/console/jobs.ts';
import { Database } from '../../src/database/index.ts';
import { App } from '../../src/http/index.ts';
import { job } from '../../src/jobs/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { createJobsTables } from '../jobs/tables.ts';

let databaseUrl = '';

beforeEach(() => {
  databaseUrl = `sqlite:${join(mkdtempSync(join(tmpdir(), 'orbel-')), 'jobs.db')}`;
});

const sendJob = job('orders.send', z.object({})).handle(() => undefined);

async function run(name: string, ...words: readonly string[]): Promise<Output | undefined> {
  const build = (): App => new App(testConfig({ databaseUrl })).jobs(() => [sendJob]);
  const call = {
    root: '.',
    source: import.meta.dirname,
    input: process.stdin,
    build,
    options: {},
    words,
    print: () => undefined,
  };

  return await jobsCommands.find((command) => command.name === name)?.run(call);
}

/** Creates the tables, with a failed job, a job that is late and a worker that is gone. */
async function fill(): Promise<void> {
  const database = new Database(databaseUrl);
  const [error, second] = ['no\n\u001b[2Jpaper', 1_767_225_600_000];

  await createJobsTables(database);
  await sql`INSERT INTO orbel_jobs VALUES
    ('a', 'orders.send', '{}', NULL, 'failed', 2, 3, 3, 1, 1, NULL, NULL, NULL, ${error}, ${second}),
    ('b', 'orders.send', '{}', NULL, 'queued', 2, 0, 3, 1, 1, NULL, 1, NULL, NULL, 1)`.execute(database.queries);
  await sql`INSERT INTO orbel_job_workers VALUES ('w', ${second}, ${second}, 1), ('x', ${second}, 1, 9e15)`.execute(
    database.queries,
  );
  await database.close();
}

test('jobs status shows the counts, the workers and the failures, without a control character', async () => {
  await fill();

  const status = await run('jobs status');

  expect(status?.value).toMatchObject({ queued: 1, running: 0, failed: 1, failures: [{ id: 'a' }] });
  expect(status?.text.replace(/\d+ ms/, '5 ms')).toBe(
    [
      '1 queued, 0 running, 1 failed. The oldest late job has waited 5 ms.',
      '',
      'WORKER  STARTED AT                SEEN AT                   LATE',
      'w       2026-01-01T00:00:00.000Z  2026-01-01T00:00:00.000Z  yes',
      'x       2026-01-01T00:00:00.000Z  1970-01-01T00:00:00.001Z  no',
      '',
      'FAILED JOB  NAME         ATTEMPTS  RECORDED AT               LAST ERROR',
      'a           orders.send  3         2026-01-01T00:00:00.000Z  no [2Jpaper',
    ].join('\n'),
  );
});

test('jobs status shows the regular jobs, with their next time', async () => {
  const database = new Database(databaseUrl);

  await createJobsTables(database);
  await sql`INSERT INTO orbel_job_schedules VALUES
    ('orders.cancel_unpaid', '0 3 * * *', 'Europe/Paris', 1),
    ('orders.report', '0 8 * * 1', 'UTC', 32503680000000)`.execute(database.queries);
  await database.close();
  expect((await run('jobs status'))?.text.split('\n').slice(4)).toEqual([
    'REGULAR JOB           CRON       TIME ZONE     NEXT AT                   LATE',
    'orders.cancel_unpaid  0 3 * * *  Europe/Paris  1970-01-01T00:00:00.001Z  yes',
    'orders.report         0 8 * * 1  UTC           3000-01-01T00:00:00.000Z  no',
  ]);
});

test('jobs status shows the jobs that no handler does', async () => {
  await fill();

  const database = new Database(databaseUrl);

  await sql`UPDATE orbel_jobs SET name = 'orders.new' WHERE id = 'b'`.execute(database.queries);
  await database.close();

  const status = await run('jobs status');

  expect(status?.value).toMatchObject({ undeclared: [{ name: 'orders.new', jobs: 1 }] });
  expect(status?.text).toContain('\n\nUNDECLARED JOB  JOBS\norders.new      1\n\nFAILED JOB');
});

test('jobs status says that no worker runs', async () => {
  const database = new Database(databaseUrl);

  await createJobsTables(database);
  await database.close();
  expect((await run('jobs status'))?.text).toBe(
    '0 queued, 0 running, 0 failed. No job is late.\n\nNo worker runs: npx orbel jobs work',
  );
});

test('jobs retry answers the id of the job, which has not failed any more', async () => {
  await fill();
  expect(await run('jobs retry', 'a')).toEqual({ value: { id: 'a' }, text: 'The job waits for a worker.' });
  await expect(run('jobs delete', 'a')).rejects.toThrow('the job is queued, and only a failed one changes');
});

test('jobs delete frees the place of a failed job', async () => {
  await fill();
  expect(await run('jobs delete', 'a')).toEqual({ value: { id: 'a' }, text: 'Job deleted.' });
  await expect(run('jobs delete', 'a')).rejects.toThrow('there is no job');
});

test.each(['jobs retry', 'jobs delete'])('%s takes one id', async (name) => {
  await expect(run(name)).rejects.toThrow('Give the id of one failed job');
  await expect(run(name, 'a', 'b')).rejects.toThrow('Give the id of one failed job');
});

test('without the tables, the command says how to create them', async () => {
  await expect(run('jobs status')).rejects.toThrow('This command needs the tables orbel_jobs');
});
