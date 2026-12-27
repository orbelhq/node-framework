import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { migrateCommands } from '../../src/console/migrate.ts';

const file = 'database/migrations/0001_create_posts.sql';

/** Runs a command in the project of a folder, and gives its text. */
async function textOf(root: string, name: string, ...words: readonly string[]): Promise<string | undefined> {
  return textIn('local', root, [name, ...words]);
}

async function textIn(environment: string, root: string, [name, ...words]: string[]): Promise<string | undefined> {
  const build = (): App => new App(testConfig({ databaseUrl: `sqlite:${root}/database.sqlite`, environment }));
  const command = migrateCommands.find((known) => known.name === name);
  const output = await command?.run({
    root,
    source: import.meta.dirname,
    input: process.stdin,
    build,
    options: {},
    words,
    print: () => undefined,
  });

  return output?.text;
}

function newProject(): string {
  return mkdtempSync(join(tmpdir(), 'orbel-'));
}

test('a migration is written, then waits', async () => {
  const root = newProject();

  expect(await textOf(root, 'migrate')).toBe('Nothing to migrate.');
  expect(await textOf(root, 'make migration', 'create_posts')).toBe(`Created: ${file}`);
  expect(await textOf(root, 'migrate status')).toContain('0001_create_posts.sql  pending');
});

test('a migration is applied once', async () => {
  const root = newProject();

  await textOf(root, 'make migration', 'create_posts');
  writeFileSync(join(root, file), 'CREATE TABLE posts (id INTEGER PRIMARY KEY);');

  expect(await textOf(root, 'migrate')).toBe('Applied: 0001_create_posts.sql');
  expect(await textOf(root, 'migrate status')).toMatch(/0001_create_posts\.sql {2}\d{4}-/);
  expect(await textOf(root, 'migrate')).toBe('Nothing to migrate.');
});

test('db reset erases the rows, and applies the migrations again', async () => {
  const root = newProject();

  await textOf(root, 'make migration', 'create_posts');
  writeFileSync(join(root, file), 'CREATE TABLE posts (id INTEGER PRIMARY KEY); INSERT INTO posts VALUES (7);');
  await textOf(root, 'migrate');

  expect(await textOf(root, 'db reset')).toBe('Erased the database.\nApplied: 0001_create_posts.sql');
  expect(await textOf(root, 'db reset')).toBe('Erased the database.\nApplied: 0001_create_posts.sql');
});

test.each(['production', 'staging', 'Local'])('db reset is refused in %s', async (environment) => {
  const root = newProject();

  await textOf(root, 'make migration', 'create_posts');
  await textOf(root, 'migrate');

  await expect(textIn(environment, root, ['db reset'])).rejects.toThrow(`testing only, not "${environment}"`);
  expect(await textOf(root, 'migrate')).toBe('Nothing to migrate.');
});

test('a migration needs a name', async () => {
  await expect(textOf(newProject(), 'make migration')).rejects.toThrow('write it as create_posts');
});

test.each([
  ['make migration idempotency', '0001_create_idempotency_keys.sql'],
  ['make migration jobs', '0001_create_orbel_jobs.sql'],
])('%s writes %s, once', async (command, name) => {
  const root = newProject();
  const path = `database/migrations/${name}`;

  expect(await textOf(root, command)).toBe(`Created: ${path}\nCreate its table: npx orbel migrate`);
  expect(await textOf(root, 'migrate')).toBe(`Applied: ${name}`);
  await expect(textOf(root, command)).rejects.toThrow(`${path} exists already`);
});
