import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { Database, type DatabaseDriver } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { App } from '../../src/http/index.ts';
import { DatabaseSessions } from '../../src/session/database.ts';
import { testConfig } from '../../src/testing/index.ts';

const createSessions = sql`CREATE TABLE sessions (id VARCHAR(64) PRIMARY KEY, content TEXT NOT NULL,
  expires_at BIGINT NOT NULL)`;

async function newApp(): Promise<{ app: App; store: DatabaseSessions }> {
  const app = new App(testConfig());
  const store = new DatabaseSessions(app.database);

  await createSessions.execute(app.database.queries);

  return { app: app.sessionStore(store), store };
}

async function countRows({ database }: App): Promise<number> {
  return (await sql`SELECT id FROM sessions`.execute(database.queries)).rows.length;
}

afterEach(() => {
  setSystemTime();
});

test('the sessions of the application are in the database', async () => {
  const { app } = await newApp();
  const sessions = app.sessions(z.object({ name: z.string() }));
  const { token } = await sessions.start('7', { name: 'Ada' });
  const { rows } = await sql`SELECT * FROM sessions`.execute(app.database.queries);

  expect((await sessions.find(token))?.values).toEqual({ name: 'Ada' });
  expect(JSON.stringify(rows)).not.toContain(token);
  await sessions.endAll('7');
  await sessions.endAll('7');
  expect([await sessions.find(token), await countRows(app)]).toEqual([undefined, 2]);
});

test('a value is replaced, then deleted once', async () => {
  const { store } = await newApp();

  await store.set('a', { one: 1 }, 60);
  await store.set('a', [2], 60);
  expect([await store.get('a'), await store.get('b')]).toEqual([[2], undefined]);
  expect([await store.delete('a'), await store.delete('a')]).toEqual([true, false]);
});

test('the driver says how a value is replaced', async () => {
  const like: DatabaseDriver = {
    ...sqlite,
    upsert: (insertion) => insertion.onDuplicateKeyUpdate({ id: 'a' }),
    schemes: ['like'],
    open: () => sqlite.open('sqlite::memory:'),
  };
  const store = new DatabaseSessions(new Database('like::memory:', [like]));

  // The server of `bun run servers` runs it: SQLite only shows that it is another statement.
  await expect(store.set('a', 1, 60)).rejects.toThrow('near "duplicate": syntax error');
});

test('a value leaves with its time, and its row when the expired ones are deleted', async () => {
  const { app, store } = await newApp();

  await store.set('short', 1, 60);
  await store.set('long', 2, 120);
  setSystemTime(Date.now() + 60_000);
  expect([await store.get('short'), await store.get('long'), await countRows(app)]).toEqual([undefined, 2, 2]);
  await store.deleteExpired();
  expect([await store.get('long'), await countRows(app)]).toEqual([2, 1]);
});

test('the hourly cleaning of the API also deletes the expired sessions', async () => {
  const { app, store } = await newApp();

  await store.set('old', 1, -1);
  await store.set('new', 2, 60);
  await app.prune();
  expect([await store.get('new'), await countRows(app)]).toEqual([2, 1]);
});
