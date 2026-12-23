import { join } from 'node:path';

import { findMigration, type Migration, migrationsFolder, writeMigration } from '../database/index.ts';
import type { App } from '../http/index.ts';
import { keysTable } from '../idempotency/index.ts';
import { type Call, changed, type Command, migrateNext, onApi, type Output, table } from './command.ts';

async function migrate({ database }: App, { root }: Call): Promise<Output> {
  const applied = await database.migrate(join(root, migrationsFolder));
  const text = applied.map((name) => `Applied: ${name}`).join('\n');

  return { value: { applied }, text: text || 'Nothing to migrate.' };
}

function rowOf({ name, applied_at }: Migration): readonly string[] {
  return [name, applied_at ?? 'pending'];
}

async function showStatus({ database }: App, { root }: Call): Promise<Output> {
  const migrations = await database.migrations(join(root, migrationsFolder));

  return { value: { migrations }, text: table([['MIGRATION', 'APPLIED AT'], ...migrations.map(rowOf)]) };
}

// Once: a second migration would create the same table, and fail.
function makeIdempotency({ database: { driver } }: App, { root }: Call): Output {
  const folder = join(root, migrationsFolder);
  const name = 'create_idempotency_keys';
  const present = findMigration(folder, name);

  if (present !== undefined) {
    throw new Error(`${migrationsFolder}/${present} exists already: nothing was written.`);
  }

  const file = writeMigration(folder, name, keysTable(driver));

  return changed({
    created: [`${migrationsFolder}/${file}`],
    updated: [],
    next: migrateNext,
  });
}

function makeMigration({ root, words: [name = ''] }: Call): Output {
  const file = writeMigration(join(root, migrationsFolder), name);

  return changed({ created: [`${migrationsFolder}/${file}`], updated: [], next: '' });
}

/** The commands of the database: its migrations, one `.sql` file each. */
export const migrateCommands: readonly Command[] = [
  { name: 'migrate', description: 'Apply the migrations of database/migrations that wait', run: onApi(migrate) },
  {
    name: 'migrate status',
    description: 'List the migrations, with when each was applied',
    run: onApi(showStatus),
  },
  {
    name: 'make migration',
    description: 'Create the next migration of database/migrations: make migration create_posts',
    run: makeMigration,
  },
  {
    name: 'make migration idempotency',
    description: 'Create the migration of the table of the idempotent routes, for the database of DATABASE_URL',
    run: onApi(makeIdempotency),
  },
];
