import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { sql } from 'kysely';

import type { Connection, DatabaseDriver, Queries } from './driver.ts';

/** Where a project keeps its migrations, one `.sql` file each. */
export const migrationsFolder = 'database/migrations';

/** A migration of the project, and when it was applied, in UTC. */
export interface Migration {
  readonly name: string;
  /** `null` while it waits. */
  readonly applied_at: string | null;
}

function namesIn(folder: string): readonly string[] {
  const files = existsSync(folder) ? readdirSync(folder) : [];

  return files.filter((name) => name.endsWith('.sql')).sort();
}

/** Every migration of a folder, in the order of their names, with when each was applied. */
export async function readMigrations(queries: Queries, folder: string): Promise<readonly Migration[]> {
  await sql`CREATE TABLE IF NOT EXISTS migrations
    (name VARCHAR(255) PRIMARY KEY, applied_at VARCHAR(32) NOT NULL)`.execute(queries);

  const applied = await queries.selectFrom('migrations').select(['name', 'applied_at']).execute();
  const dates = new Map(applied.map((row) => [row.name, String(row.applied_at)]));

  return namesIn(folder).map((name) => ({ name, applied_at: dates.get(name) ?? null }));
}

/** What the migrations run on. */
export interface Target {
  readonly driver: DatabaseDriver;
  readonly connection: Connection;
  readonly queries: Queries;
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
    await transaction.insertInto('migrations').values({ name, applied_at: new Date().toISOString() }).execute();

    return true;
  });
}

function failureOf(name: string, { keepsSchemaChanges }: DatabaseDriver, cause: unknown): Error {
  const kept = keepsSchemaChanges
    ? ' The CREATE, ALTER and DROP before this statement are applied: undo them before you migrate again.'
    : '';

  return new Error(`${name}: ${(cause as Error).message}.${kept}`, { cause });
}

async function applyFile(target: Target, folder: string, name: string): Promise<boolean> {
  const script = readFileSync(join(folder, name), 'utf8');

  return apply(target, name, script).catch((cause: unknown) => {
    throw failureOf(name, target.driver, cause);
  });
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

/**
 * Applies the migrations of a folder that wait, in the order of their names, and gives those names. Of two processes
 * at once, the second waits for the first.
 */
export async function applyMigrations(target: Target, folder: string): Promise<readonly string[]> {
  const { migrationLock: lock } = target.driver;

  if (lock === undefined) {
    return applyWaiting(target, folder);
  }

  return target.queries.connection().execute(async (queries) => {
    await sql.raw(lock.take).execute(queries);

    try {
      return await applyWaiting({ ...target, queries }, folder);
    } finally {
      await sql.raw(lock.release).execute(queries);
    }
  });
}

function numberOf(name: string): number {
  return Number.parseInt(name, 10) || 0;
}

/** The file of the next migration of a folder: `0002_create_posts.sql` for `create_posts`. */
export function nextMigration(folder: string, name: string): string {
  if (!/^[a-z][a-z\d]*(_[a-z\d]+)*$/.test(name)) {
    throw new TypeError(`${JSON.stringify(name)} is no name of a migration: write it as create_posts.`);
  }

  const next = Math.max(0, ...namesIn(folder).map(numberOf)) + 1;

  return `${String(next).padStart(4, '0')}_${name}.sql`;
}

/** The file of the migration of a folder that has this name, whatever its number. */
export function findMigration(folder: string, name: string): string | undefined {
  return namesIn(folder).find((file) => file.replace(/^\d+_/, '') === `${name}.sql`);
}

/** Writes the next migration of a folder, with its statements if they are known, and gives its file. */
export function writeMigration(folder: string, name: string, script = ''): string {
  const file = nextMigration(folder, name);

  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, file), `-- ${name}: applied once by orbel migrate, in a transaction.\n${script}`, {
    flag: 'wx',
  });

  return file;
}
