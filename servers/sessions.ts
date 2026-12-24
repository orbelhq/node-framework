// The sessions on a real server, PostgreSQL or MySQL, that DATABASE_URL names.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

import { sql } from 'kysely';

import { DatabaseSessions } from '@orbel/framework';
import { Database } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';

const database = new Database(String(process.env['DATABASE_URL']), [postgres, mysql]);
const store = new DatabaseSessions(database);

before(async () => {
  await sql`DROP TABLE IF EXISTS sessions`.execute(database.queries);
  await sql`CREATE TABLE sessions
    (id VARCHAR(64) PRIMARY KEY, content TEXT NOT NULL, expires_at BIGINT NOT NULL)`.execute(database.queries);
});

await test('a session is kept, replaced, and deleted by one request alone', async () => {
  await store.set('a', { one: 1 }, 60);
  await store.set('a', { two: 'é' }, 60);
  assert.deepEqual([await store.get('a'), await store.get('b')], [{ two: 'é' }, undefined]);

  const deleted = await Promise.all([store.delete('a'), store.delete('a')]);

  assert.deepEqual(deleted.sort(), [false, true]);
});

await test('an expired session opens nothing, and its row leaves alone', async () => {
  await store.set('old', 1, -1);
  await store.set('new', 2, 60);
  assert.equal(await store.get('old'), undefined);
  await store.deleteExpired();
  assert.deepEqual([await store.delete('old'), await store.get('new')], [false, 2]);
});

await test('two instances delete thousands of expired sessions at once', async () => {
  const old = Array.from({ length: 2500 }, (_, index) => ({ id: `old ${String(index)}`, content: '1', expires_at: 1 }));

  await database.queries.insertInto('sessions').values(old).execute();
  await Promise.all([store.deleteExpired(), database.deleteExpired()]);

  const { rows } = await sql`SELECT id FROM sessions`.execute(database.queries);

  assert.equal(rows.length, 1);
});

await database.close();
