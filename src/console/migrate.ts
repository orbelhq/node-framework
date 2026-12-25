import { join } from 'node:path';

import { isDevelopment } from '../config/index.ts';
import {
  type DatabaseDriver,
  findMigration,
  type Migration,
  migrationsFolder,
  writeMigration,
} from '../database/index.ts';
import type { App } from '../http/index.ts';
import { keysTable } from '../idempotency/index.ts';
import { jobsTables } from '../jobs/index.ts';
import { type Call, changed, type Command, migrateNext, onApi, type Output, table } from './command.ts';

async function migrate({ database }: App, { root }: Call): Promise<Output> {
  const applied = await database.migrate(join(root, migrationsFolder));
  const text = applied.map((name) => `Applied: ${name}`).join('\n');

  return { value: { applied }, text: text || 'Nothing to migrate.' };
}

// It asks nothing, so that it does the same in a script: APP_ENV alone, production by default, protects a server.
async function reset(app: App, call: Call): Promise<Output> {
  if (!isDevelopment(app.config)) {
    throw new Error(
      'orbel db reset erases the whole database: it runs with APP_ENV=local, development or testing only, ' +
        `not ${JSON.stringify(app.config.environment)}.`,
    );
  }

  await app.database.erase();

  const { value, text } = await migrate(app, call);

  return { value, text: `Erased the database.\n${text}` };
}

function rowOf({ name, applied_at }: Migration): readonly string[] {
  return [name, applied_at ?? 'pending'];
}

async function showStatus({ database }: App, { root }: Call): Promise<Output> {
  const migrations = await database.migrations(join(root, migrationsFolder));

  return { value: { migrations }, text: table([['MIGRATION', 'APPLIED AT'], ...migrations.map(rowOf)]) };
}

// Once: a second migration would create the same table, and fail.
function makeTables(name: string, scriptOf: (driver: DatabaseDriver) => string): Command['run'] {
  return onApi(({ database: { driver } }, { root }) => {
    const folder = join(root, migrationsFolder);
    const present = findMigration(folder, name);

    if (present !== undefined) {
      throw new Error(`${migrationsFolder}/${present} exists already: nothing was written.`);
    }

    const file = writeMigration(folder, name, scriptOf(driver));

    return changed({
      created: [`${migrationsFolder}/${file}`],
      updated: [],
      next: migrateNext,
    });
  });
}

function makeMigration({ root, words: [name = ''] }: Call): Output {
  const file = writeMigration(join(root, migrationsFolder), name);

  return changed({ created: [`${migrationsFolder}/${file}`], updated: [], next: '' });
}

/** The commands of the database: its migrations, one `.sql` file each. */
export const migrateCommands: readonly Command[] = [
  {
    name: 'db reset',
    description:
      'Erase the whole database, then apply the migrations again; refused out of APP_ENV=local, development or testing',
    run: onApi(reset),
  },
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
    run: makeTables('create_idempotency_keys', keysTable),
  },
  {
    name: 'make migration jobs',
    description: 'Create the migration of the tables of the background jobs, for the database of DATABASE_URL',
    run: makeTables('create_orbel_jobs', jobsTables),
  },
];
