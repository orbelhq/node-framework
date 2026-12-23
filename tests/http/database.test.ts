import { sql } from 'kysely';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { App } from '../../src/http/app.ts';
import { route } from '../../src/routing/index.ts';
import type { Storage, Table } from '../../src/store/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';

const User = z.object({ id: z.int(), name: z.string() });

function usersOf(storage: Storage): Table<z.infer<typeof User>> {
  return storage.table('users', User, { unique: ['name'] });
}

test('seeds are stored together, or not at all', async () => {
  const app = new App(testConfig()).seeds(async (seeder) => {
    await seeder.add('users', 2, async () => {
      await usersOf(seeder.storage).create({ name: 'Ada' });
    });
  });

  await sql`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT UNIQUE)`.execute(app.storage.queries);

  await expect(app.seed()).rejects.toThrow('The name field is already taken.');
  await expect(usersOf(app.storage).find(1)).rejects.toMatchObject({ name: 'MissingRowError' });
});

test('a database that is busy is a 503', async () => {
  const busy = Object.assign(new Error('database is locked'), { errcode: 5 });
  const users = route.get('/users').handle(() => Promise.reject(busy));
  const response = await client(new App(testConfig()).version(1, () => [users])).get('/v1/users');

  expect([response.status, response.headers.get('Retry-After')]).toEqual([503, '1']);
});
