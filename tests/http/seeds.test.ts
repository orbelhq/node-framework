import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { nextSeed, readSeeds } from '../../src/http/seeds.ts';
import { testConfig } from '../../src/testing/index.ts';

function folderOf(files: Readonly<Record<string, string>>): string {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  for (const [name, code] of Object.entries(files)) {
    writeFileSync(join(folder, name), code);
  }

  return folder;
}

function seedOf(name: string): string {
  return `export default (seeder) => seeder.add('${name}', 1, () => Promise.resolve());`;
}

test('the files of the folder run in the order of their names', async () => {
  const folder = folderOf({ '0010_orders.ts': seedOf('orders'), '0002_users.ts': seedOf('users'), 'notes.md': '' });

  expect(Object.keys(await new App(testConfig()).seed(folder))).toEqual(['users', 'orders']);
  expect(nextSeed(folder, 'tags')).toBe('0011_tags.ts');
});

test('the seeds that the project names replace the folder', async () => {
  const app = new App(testConfig()).seeds((seeder) => seeder.add('tags', 2, () => Promise.resolve()));

  expect(await app.seed(folderOf({ '0001_users.ts': seedOf('users') }))).toEqual({ tags: 2 });
});

test('a project without a folder has no seed', async () => {
  expect(await new App(testConfig()).seed('missing')).toEqual({});
});

test('a file that exports no seed by default is named', async () => {
  const folder = folderOf({ '0001_users.ts': 'export const seedUsers = 1;' });

  await expect(readSeeds(folder)).rejects.toThrow(
    `${folder}/0001_users.ts must export its seed: export default async function seedUsers(`,
  );
});
