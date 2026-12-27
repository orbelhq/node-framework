import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import type { Seeder } from '../../src/data/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { runLine } from '../../src/console/console.ts';
import { seedCommands } from '../../src/console/seed.ts';

function run(app: App): unknown {
  return seedCommands[0]?.run({
    root: '.',
    source: import.meta.dirname,
    input: process.stdin,
    build: () => app,
    options: {},
    words: [],
    print: () => undefined,
  });
}

const seen: string[] = [];

async function see(name: string): Promise<void> {
  await Promise.resolve();
  seen.push(name);
}

function seedUsers(seeder: Seeder): Promise<void> {
  return seeder.add('users', 2, () => see('user'));
}

function seedBooks(seeder: Seeder): Promise<void> {
  return seeder.add('books', 1, () => see('book'));
}

test('db seed runs the seeds of the API in order, and counts their rows', async () => {
  const app = new App(testConfig());

  app.seeds(seedUsers, seedBooks);

  expect(await run(app)).toEqual({
    value: { seeded: { users: 2, books: 1 } },
    text: 'Seeded users: 2 rows, books: 1 rows',
  });
  expect(seen).toEqual(['user', 'user', 'book']);
});

test('an API without a seed says how to add one', async () => {
  expect(await run(new App(testConfig()))).toEqual({
    value: { seeded: {} },
    text: 'Nothing to seed: write a file of database/seeds with orbel make seed users.',
  });
});

test('make seed writes the next file, which db seed runs once its number is given', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));
  const file = 'database/seeds/0001_order_lines.ts';
  const said: string[] = [];
  const say = (text: string): unknown => said.push(text);
  const project = { root, source: import.meta.dirname, input: process.stdin, build: (): App => new App(testConfig()) };

  symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
  await runLine(project, ['make', 'seed', 'order_lines'], { print: say, printError: say });

  const written = readFileSync(join(root, file), 'utf8');

  writeFileSync(join(root, file), written.replace(/0,/, '3,'));
  await runLine(project, ['db', 'seed'], { print: say, printError: say });

  expect(written).toContain('export default async function seedOrderLines(seeder: Seeder): Promise<void> {');
  expect(said).toEqual([`Created: ${file}\nWrite its rows, then run: npx orbel db seed`, 'Seeded order_lines: 3 rows']);
});
