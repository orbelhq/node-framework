import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import { afterEach, expect, setSystemTime, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import type { DatabaseDriver } from '../../src/database/driver.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { applyMigrations, readMigrations, writeMigration } from '../../src/database/migrations.ts';

function folderOf(files: Readonly<Record<string, string>>): string {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  for (const [name, script] of Object.entries(files)) {
    writeFileSync(join(folder, name), script);
  }

  return folder;
}

afterEach(() => {
  setSystemTime();
});

const posts = 'CREATE TABLE posts (id INTEGER); INSERT INTO posts VALUES (1); INSERT INTO posts VALUES (2);';

test('each file runs whole, once, in the order of the names', async () => {
  const folder = folderOf({ '0002_more.sql': 'INSERT INTO posts VALUES (3)', '0001_posts.sql': posts, 'notes.md': '' });
  const { queries } = await migrated(folder);

  expect(await queries.selectFrom('posts').selectAll().execute()).toHaveLength(3);
  expect(await readMigrations(queries, folder)).toEqual([
    { name: '0001_posts.sql', applied_at: expect.stringMatching(/^\d{4}-/) as string },
    { name: '0002_more.sql', applied_at: expect.stringMatching(/Z$/) as string },
  ]);
});

async function migrated(folder: string): Promise<Database> {
  const database = new Database('sqlite::memory:');

  await database.migrate(folder);

  return database;
}

const migrate = `import { Database } from ${JSON.stringify(resolve('src/database/index.ts'))};

const [url, folder] = process.argv.slice(-2);

console.log(JSON.stringify(await new Database(url).migrate(folder)));
`;

test('of processes that migrate at once, one applies each file', async () => {
  const folder = folderOf({ 'migrate.ts': migrate, '0001_posts.sql': posts, '0002_tags.sql': 'CREATE TABLE tags (a)' });
  const words = [join(folder, 'migrate.ts'), `sqlite:${folder}/database.sqlite`, folder];
  const run = promisify(execFile);
  const ended = await Promise.all([1, 2, 3].map(() => run(process.execPath, words)));
  const applied = ended.flatMap(({ stdout }) => JSON.parse(stdout) as readonly string[]);

  expect(applied.sort()).toEqual(['0001_posts.sql', '0002_tags.sql']);
});

test('a migration applied since the list was read is left', async () => {
  const folder = folderOf({ '0001_posts.sql': posts });
  const database = new Database('sqlite::memory:');

  expect(await Promise.all([database.migrate(folder), database.migrate(folder)])).toEqual([['0001_posts.sql'], []]);
});

async function openLocked(take: string): Promise<Database> {
  const driver: DatabaseDriver = {
    ...sqlite,
    schemes: ['locked'],
    open: () => sqlite.open('sqlite::memory:'),
    migrationLock: { take, release: "INSERT INTO locks VALUES ('released')" },
  };
  const database = new Database('locked://main', [driver]);

  await sql`CREATE TABLE locks (state TEXT)`.execute(database.queries);

  return database;
}

async function statesOf({ queries }: Database): Promise<readonly unknown[]> {
  const rows = await queries.selectFrom('locks').select('state').execute();

  return rows.map(({ state }) => state);
}

const marked = { '0001_posts.sql': "INSERT INTO locks VALUES ('migrated')" };

test('a database with a lock is held while its migrations run', async () => {
  const database = await openLocked("INSERT INTO locks VALUES ('taken')");

  await database.migrate(folderOf(marked));
  expect(await statesOf(database)).toEqual(['taken', 'migrated', 'released']);
});

test('a lock that is not free is asked for again', async () => {
  const database = await openLocked(
    'INSERT INTO locks SELECT count(*) FROM locks RETURNING CAST(state AS INT) AS held',
  );

  await database.migrate(folderOf(marked));
  expect(await statesOf(database)).toEqual(['0', '1', 'migrated', 'released']);
});

test('a lock that another process holds for a minute is an error, and is not released', async () => {
  const database = await openLocked('SELECT 0 AS held');
  const migrating = database.migrate(folderOf(marked));

  await expect(Promise.race([migrating, setTimeout(250, 'waiting')])).resolves.toBe('waiting');
  setSystemTime(Date.now() + 60_000);
  await expect(migrating).rejects.toThrow('Another process has been applying the migrations for more than a minute');
  expect(await statesOf(database)).toEqual([]);
});

const alone = '-- orbel:no-transaction\n';

test('a file whose first line refuses a transaction runs without one, on a database with a lock', async () => {
  const database = await openLocked('SELECT 1 AS held');
  const folder = folderOf({ '0001_vacuum.sql': `${alone}VACUUM` });

  expect([await database.migrate(folder), await database.migrate(folder)]).toEqual([['0001_vacuum.sql'], []]);
  await expect(database.migrate(folderOf({ '0002_vacuum.sql': `\n${alone}VACUUM` }))).rejects.toThrow('transaction.');
  await expect(migrated(folder)).rejects.toThrow('cannot VACUUM from within a transaction');
});

test('a connection that limits the wait of such a file runs it', async () => {
  const scripts: string[] = [];
  const runAlone = (_queries: unknown, script: string): Promise<void> => Promise.resolve(void scripts.push(script));
  const { driver, queries } = await openLocked('SELECT 1 AS held');
  const connection = { ...sqlite.open('sqlite::memory:'), runAlone };
  const folder = folderOf({ '0001_vacuum.sql': `${alone}VACUUM`, '0002_posts.sql': posts });

  expect(await applyMigrations({ driver, queries, connection }, folder)).toEqual(['0001_vacuum.sql', '0002_posts.sql']);
  expect(scripts).toEqual([`${alone}VACUUM`]);
});

test('a file that fails without a transaction says what to do, and is not recorded', async () => {
  const database = await openLocked('SELECT 1 AS held');
  const folder = folderOf({ '0001_wrong.sql': `${alone}NOPE` });

  await expect(database.migrate(folder)).rejects.toThrow(
    'near "NOPE": syntax error. It ran outside a transaction: undo what it left before you migrate again.',
  );
  expect(await database.migrations(folder)).toEqual([{ name: '0001_wrong.sql', applied_at: null }]);
  expect(await statesOf(database)).toEqual(['released']);
});

test('a file that fails leaves nothing behind, and the ones before it stay', async () => {
  const folder = folderOf({ '0001_posts.sql': posts, '0002_wrong.sql': 'CREATE TABLE tags (id INTEGER); NOPE;' });
  const database = new Database('sqlite::memory:');

  await expect(database.migrate(folder)).rejects.toThrow('0002_wrong.sql: near "NOPE": syntax error.');
  expect((await database.migrations(folder)).map(({ applied_at }) => applied_at === null)).toEqual([false, true]);
  await expect(database.queries.selectFrom('tags').selectAll().execute()).rejects.toThrow('no such table');
});

test('a database that keeps the changes of a schema says so', async () => {
  const connection = sqlite.open('sqlite::memory:');
  const driver = { ...sqlite, keepsSchemaChanges: true };
  const { queries } = new Database('sqlite::memory:');
  const folder = folderOf({ '0001_wrong.sql': 'NOPE' });

  await expect(applyMigrations({ driver, queries, connection }, folder)).rejects.toThrow('undo them');
});

test('the next migration follows the highest number', () => {
  const folder = join(folderOf({}), 'migrations');

  expect([writeMigration(folder, 'create_posts'), writeMigration(folder, 'add_tags')]).toEqual([
    '0001_create_posts.sql',
    '0002_add_tags.sql',
  ]);
  expect(readFileSync(join(folder, '0001_create_posts.sql'), 'utf8')).toStartWith('-- create_posts');
  writeFileSync(join(folder, 'first.sql'), '');
  expect(writeMigration(folder, 'more')).toBe('0003_more.sql');
  expect(readdirSync(folder)).toHaveLength(4);
});
