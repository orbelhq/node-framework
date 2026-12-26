import { expect, test } from 'bun:test';
import { sql } from 'kysely';

import type { Database } from '../../src/database/index.ts';
import { WorkerSigns } from '../../src/jobs/signs.ts';
import { databaseWithJobs } from './tables.ts';

type Row = Readonly<{ id: string; started_at: number; seen_at: number; expected_by: number }>;

function silenceOf(row?: Row): number {
  return Number(row?.expected_by) - Number(row?.seen_at);
}

async function workersOf({ queries }: Database): Promise<readonly Row[]> {
  return (await sql<Row>`SELECT * FROM orbel_job_workers`.execute(queries)).rows;
}

test('a sign says until when the worker may stay silent', async () => {
  const database = await databaseWithJobs();
  const signs = new WorkerSigns(database);

  await signs.give();

  const [first] = await workersOf(database);

  await signs.give(5000);

  const rows = await workersOf(database);

  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: String(first?.id), started_at: Number(first?.started_at) });
  expect([silenceOf(first), silenceOf(rows[0])]).toEqual([30_000, 35_000]);
});

test('a worker that stops deletes its row, and comes back by itself', async () => {
  const database = await databaseWithJobs();
  const [signs, other] = [new WorkerSigns(database), new WorkerSigns(database)];

  await signs.give();
  await other.give();
  await signs.end();
  expect(await workersOf(database)).toHaveLength(1);
  await signs.give();
  expect(await workersOf(database)).toHaveLength(2);
});

test('a worker that is gone for more than a day is forgotten', async () => {
  const database = await databaseWithJobs();
  const now = Date.now();

  for (const [id, age] of Object.entries({ old: 86_500_000, late: 86_000_000 })) {
    await sql`INSERT INTO orbel_job_workers VALUES (${id}, 0, 0, ${now - age})`.execute(database.queries);
  }

  await new WorkerSigns(database).forgetOthers();
  expect((await workersOf(database)).map(({ id }) => id)).toEqual(['late']);
});
