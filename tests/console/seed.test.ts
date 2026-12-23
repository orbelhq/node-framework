import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import type { Seeder } from '../../src/store/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { seedCommands } from '../../src/console/seed.ts';

function run(app: App): unknown {
  return seedCommands[0]?.run({
    root: '.',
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
    text: 'Nothing to seed: add a seed with app.seeds(...) in bootstrap/routes.ts.',
  });
});
