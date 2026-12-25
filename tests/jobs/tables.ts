import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Database, writeMigration } from '../../src/database/index.ts';
import { jobsTables } from '../../src/jobs/table.ts';

/** Creates the tables of the jobs in a database, by the migration of a project. */
export async function createJobsTables(database: Database): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  writeMigration(folder, 'create_orbel_jobs', jobsTables(database.driver));
  await database.migrate(folder);
}

/** A database in memory with the tables of the jobs. */
export async function databaseWithJobs(): Promise<Database> {
  const database = new Database('sqlite::memory:');

  await createJobsTables(database);

  return database;
}
