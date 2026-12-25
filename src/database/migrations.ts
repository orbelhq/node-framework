import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { sql } from 'kysely';

import { NumberedFiles } from '../filesystem/index.ts';
import type { Connection, DatabaseDriver, Queries } from './driver.ts';

/** Where a project keeps its migrations, one `.sql` file each. */
export const migrationsFolder = 'database/migrations';

/** A migration of the project, and when it was applied, in UTC. */
export interface Migration {
  readonly name: string;
  /** `null` while it waits. */
  readonly applied_at: string | null;
}

/** How long a migration waits for a table that others use, in seconds, before it fails. */
export const migrationLockTimeout = 5;

const migrationFiles = new NumberedFiles({ extension: '.sql', one: 'a migration', example: 'create_posts' });

/** Every migration of a folder, in the order of their names, with when each was applied. */
export async function readMigrations(queries: Queries, folder: string): Promise<readonly Migration[]> {
  await sql`CREATE TABLE IF NOT EXISTS migrations
    (name VARCHAR(255) PRIMARY KEY, applied_at VARCHAR(32) NOT NULL)`.execute(queries);

  const applied = await queries.selectFrom('migrations').select(['name', 'applied_at']).execute();
  const dates = new Map(applied.map((row) => [row.name, String(row.applied_at)]));

  return migrationFiles.namesIn(folder).map((name) => ({ name, applied_at: dates.get(name) ?? null }));
}

/** What the migrations run on. */
export interface Target {
  readonly driver: DatabaseDriver;
  readonly connection: Connection;
  readonly queries: Queries;
}

async function record(queries: Queries, name: string): Promise<void> {
  await queries.insertInto('migrations').values({ name, applied_at: new Date().toISOString() }).execute();
}

// Both or neither: the script of a migration, and the row that says it was applied. The first write makes SQLite hold
// the file: a process that waited for it finds the migration applied, and leaves it.
async function apply({ queries, connection }: Target, name: string, script: string): Promise<boolean> {
  return queries.transaction().execute(async (transaction) => {
    await transaction.updateTable('migrations').set({ name }).where('name', '=', name).execute();

    const applied = await transaction.selectFrom('migrations').select('name').where('name', '=', name).execute();

    if (applied.length > 0) {
      return false;
    }

    await connection.runScript(transaction, script);
    await record(transaction, name);

    return true;
  });
}

// What a file that fails leaves behind.
function leftBy({ keepsSchemaChanges }: DatabaseDriver, isAlone: boolean): string {
  if (isAlone) {
    return ' It ran outside a transaction: undo what it left before you migrate again.';
  }

  return keepsSchemaChanges
    ? ' The CREATE, ALTER and DROP before this statement are applied: undo them before you migrate again.'
    : '';
}

// The first line of a file whose statement refuses a transaction, such as CREATE INDEX CONCURRENTLY.
const alone = /^-- orbel:no-transaction\r?(\n|$)/;

// No other process applies it meanwhile, as this one has the lock. The connection limits its wait for a table when the
// session does not.
async function applyAlone({ queries, connection }: Target, name: string, script: string): Promise<boolean> {
  await (connection.runAlone?.(queries, script) ?? sql.raw(script).execute(queries));
  await record(queries, name);

  return true;
}

async function applyFile(target: Target, folder: string, name: string): Promise<boolean> {
  const script = readFileSync(join(folder, name), 'utf8');
  // Without a lock, the transaction is what keeps two processes from applying the file.
  const isAlone = alone.test(script) && target.driver.migrationLock !== undefined;

  try {
    return await (isAlone ? applyAlone : apply)(target, name, script);
  } catch (cause) {
    throw new Error(`${name}: ${(cause as Error).message}.${leftBy(target.driver, isAlone)}`, { cause });
  }
}

async function applyWaiting(target: Target, folder: string): Promise<readonly string[]> {
  const migrations = await readMigrations(target.queries, folder);
  const applied: string[] = [];

  for (const { name, applied_at } of migrations) {
    if (applied_at === null && (await applyFile(target, folder, name))) {
      applied.push(name);
    }
  }

  return applied;
}

// In milliseconds.
const lockWait = 60_000;
const lockPause = 100;

// The row of a driver whose statement waits for the lock itself has no `held`.
async function isTaken(queries: Queries, take: string): Promise<boolean> {
  const { rows } = await sql.raw<Readonly<{ held?: unknown }>>(take).execute(queries);

  return rows.every(({ held = 1 }) => Number(held) === 1);
}

// It asks again, and never waits in the database: CREATE INDEX CONCURRENTLY waits for every statement that runs, so
// that each of the two processes would wait for the other.
async function takeLock(queries: Queries, take: string): Promise<void> {
  const end = Date.now() + lockWait;

  while (!(await isTaken(queries, take))) {
    if (Date.now() >= end) {
      throw new Error('Another process has been applying the migrations for more than a minute: run it again later.');
    }

    await setTimeout(lockPause);
  }
}

/**
 * Applies the migrations of a folder that wait, in the order of their names, and gives those names. Of two processes
 * at once, the second waits for the first, for a minute at most.
 */
export async function applyMigrations(target: Target, folder: string): Promise<readonly string[]> {
  const { migrationLock: lock } = target.driver;

  if (lock === undefined) {
    return applyWaiting(target, folder);
  }

  return target.queries.connection().execute(async (queries) => {
    await takeLock(queries, lock.take);

    try {
      return await applyWaiting({ ...target, queries }, folder);
    } finally {
      await sql.raw(lock.release).execute(queries);
    }
  });
}

/** The file of the next migration of a folder: `0002_create_posts.sql` for `create_posts`. */
export function nextMigration(folder: string, name: string): string {
  return migrationFiles.next(folder, name);
}

/** The file of the migration of a folder that has this name, whatever its number. */
export function findMigration(folder: string, name: string): string | undefined {
  return migrationFiles.namesIn(folder).find((file) => file.replace(/^\d+_/, '') === `${name}.sql`);
}

/** Writes the next migration of a folder, with its statements if they are known, and gives its file. */
export function writeMigration(folder: string, name: string, script = ''): string {
  return migrationFiles.write(folder, name, `-- ${name}: applied once by orbel migrate, in a transaction.\n${script}`);
}
