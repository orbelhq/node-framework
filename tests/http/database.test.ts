import { sql } from 'kysely';
import { expect, test } from 'bun:test';

import { App } from '../../src/http/app.ts';
import { route } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';

test('seeds are stored together, or not at all', async () => {
  const app = new App(testConfig()).seeds(async (seeder) => {
    await seeder.add('users', 2, () => sql`INSERT INTO users (name) VALUES ('Ada')`.execute(seeder.database.queries));
  });

  await sql`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT UNIQUE)`.execute(app.database.queries);

  await expect(app.seed()).rejects.toThrow('conflicts with what is stored');
  expect((await sql`SELECT id FROM users`.execute(app.database.queries)).rows).toEqual([]);
});

test('a database that is busy is a 503', async () => {
  const busy = Object.assign(new Error('database is locked'), { errcode: 5 });
  const users = route.get('/users').handle(() => Promise.reject(busy));
  const response = await client(new App(testConfig()).version(1, () => [users])).get('/v1/users');

  expect([response.status, response.headers.get('Retry-After')]).toEqual([503, '1']);
});
