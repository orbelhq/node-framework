import { expect, test } from 'bun:test';
import { sql } from 'kysely';

import { sqlite } from '../../src/database/sqlite.ts';
import { checkTables, jobsTables } from '../../src/jobs/table.ts';
import { mysql } from '../../src/mysql/index.ts';
import { postgres } from '../../src/postgres/index.ts';
import { databaseWithJobs } from './tables.ts';

type Column = Readonly<{ name: string; type: string; notnull: number }>;

test('SQLite has the three tables, and only what may be missing is nullable', async () => {
  const { queries } = await databaseWithJobs();
  const nullable: string[] = [];

  for (const table of ['orbel_jobs', 'orbel_job_schedules', 'orbel_job_workers']) {
    const { rows } = await sql<Column>`SELECT name, type, "notnull" FROM pragma_table_info(${table})`.execute(queries);

    expect(rows.length).toBeGreaterThan(0);
    nullable.push(...rows.filter(({ notnull }) => notnull === 0).map(({ name }) => name));
  }

  expect(nullable).toEqual(['unique_key', 'expires_at', 'available_at', 'lease_id', 'last_error']);
});

test('a table that is missing says who needs it, and how to create it', async () => {
  const database = await databaseWithJobs();

  await checkTables(database, 'This command');
  await sql`DROP TABLE orbel_job_workers`.execute(database.queries);
  await expect(checkTables(database, 'This command')).rejects.toThrow(
    'This command needs the tables orbel_jobs, orbel_job_schedules, orbel_job_workers: npx orbel make migration jobs',
  );
});

test('the jobs are found by priority and time, and by key', async () => {
  const { queries } = await databaseWithJobs();
  const { rows } = await sql<{ sql: string }>`SELECT sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL
    ORDER BY name`.execute(queries);

  expect(rows.map((row) => row.sql)).toEqual([
    'CREATE UNIQUE INDEX orbel_jobs_name_unique_key ON orbel_jobs (name, unique_key)',
    'CREATE INDEX orbel_jobs_priority_available_at_id ON orbel_jobs (priority, available_at, id)',
  ]);
});

test('each database has its own types', () => {
  expect(jobsTables(sqlite)).toContain('  id TEXT NOT NULL PRIMARY KEY,\n  name TEXT NOT NULL,\n');
  expect(jobsTables(postgres)).toContain('  id CHAR(36) NOT NULL PRIMARY KEY,\n  name VARCHAR(100) NOT NULL,\n');
  expect(jobsTables(postgres)).toContain('  unique_key VARCHAR(200),\n');
  expect(jobsTables(mysql)).toContain('  unique_key VARCHAR(200) CHARACTER SET ascii COLLATE ascii_bin,\n');
  expect(jobsTables(mysql)).toContain('  priority SMALLINT NOT NULL,\n');
  expect(jobsTables(mysql)).toContain('  expires_at BIGINT,\n');
});
