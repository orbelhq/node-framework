import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { applyMigrations, readMigrations, writeMigration } from '../../src/database/migrations.ts';

function folderOf(files: Readonly<Record<string, string>>): string {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  for (const [name, script] of Object.entries(files)) {
    writeFileSync(join(folder, name), script);
  }

  return folder;
}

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
