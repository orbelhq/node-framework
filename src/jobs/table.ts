import { sql } from 'kysely';

import type { Database, DatabaseDriver } from '../database/index.ts';
import { dialectOf, type JobColumns } from './dialect.ts';

/** Where a job is: it waits, it runs, or it failed for good. */
export type JobState = 'queued' | 'running' | 'failed';

/** A row of `orbel_jobs`. Kysely takes a type here, and no interface. */
export type JobRow = Readonly<{
  id: string;
  name: string;
  payload: string;
  unique_key: string | null;
  state: JobState;
  priority: number;
  attempts: number;
  max_attempts: number;
  retry_wait_ms: number;
  lease_ms: number;
  /** The times are in milliseconds since 1970. */
  expires_at: number | null;
  available_at: number | null;
  lease_id: string | null;
  last_error: string | null;
  created_at: number;
}>;

/** A row of `orbel_job_schedules`. PostgreSQL gives a BIGINT as a text. */
export type ScheduleRow = Readonly<{ name: string; cron: string; time_zone: string; next_at: number | string }>;

/** The priorities, as a row keeps them: the first one is taken first. */
export const priorities = { high: 1, normal: 2, low: 3 } as const;

/** The tables of the jobs, that one migration creates. */
const jobTables = ['orbel_jobs', 'orbel_job_schedules', 'orbel_job_workers'] as const;

/** Throws when a table of the jobs cannot be read, and says who needs it. */
export async function checkTables({ queries }: Database, who: string): Promise<void> {
  try {
    for (const table of jobTables) {
      await sql`SELECT 1 FROM ${sql.table(table)} WHERE 1 = 0`.execute(queries);
    }
  } catch (cause) {
    const reason = `${who} needs the tables ${jobTables.join(', ')}`;

    throw new Error(`${reason}: npx orbel make migration jobs, then npx orbel migrate.`, { cause });
  }
}

function createJobs({ id, text, key, priority, moment }: JobColumns): string {
  return `CREATE TABLE orbel_jobs (
  id ${id} NOT NULL PRIMARY KEY,
  name ${text(100)} NOT NULL,
  payload TEXT NOT NULL,
  unique_key ${key},
  state ${text(10)} NOT NULL,
  priority ${priority} NOT NULL,
  attempts INTEGER NOT NULL,
  max_attempts INTEGER NOT NULL,
  retry_wait_ms ${moment} NOT NULL,
  lease_ms ${moment} NOT NULL,
  expires_at ${moment},
  available_at ${moment},
  lease_id ${id},
  last_error TEXT,
  created_at ${moment} NOT NULL
);`;
}

const jobIndexes = `CREATE INDEX orbel_jobs_priority_available_at_id ON orbel_jobs (priority, available_at, id);
CREATE UNIQUE INDEX orbel_jobs_name_unique_key ON orbel_jobs (name, unique_key);`;

function createSchedules({ text, moment }: JobColumns): string {
  return `CREATE TABLE orbel_job_schedules (
  name ${text(100)} NOT NULL PRIMARY KEY,
  cron ${text(200)} NOT NULL,
  time_zone ${text(100)} NOT NULL,
  next_at ${moment} NOT NULL
);`;
}

function createWorkers({ id, moment }: JobColumns): string {
  return `CREATE TABLE orbel_job_workers (
  id ${id} NOT NULL PRIMARY KEY,
  started_at ${moment} NOT NULL,
  seen_at ${moment} NOT NULL,
  expected_by ${moment} NOT NULL
);`;
}

/** The statements that create the tables of the jobs on a database, for the migration of a project. */
export function jobsTables(driver: DatabaseDriver): string {
  const { columns } = dialectOf(driver);
  const statements = [createJobs(columns), jobIndexes, createSchedules(columns), createWorkers(columns)];

  return `\n${statements.join('\n\n')}\n`;
}
