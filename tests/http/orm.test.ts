// What a client reads is the same whether a failure of the database comes through an ORM or not.
import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'kysely';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { type Connection, Loan } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { App } from '../../src/http/app.ts';
import { type Route, route } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';

/** SQLite that lends a stand-in for a connection, as the driver of a server lends its own. */
function open(): Connection {
  const connection = sqlite.open('sqlite::memory:');
  const loans = new AsyncLocalStorage<Loan>();
  const driver = connection.dialect.createDriver();
  const acquire = driver.acquireConnection.bind(driver);

  driver.acquireConnection = (options) => {
    loans.getStore()?.take({});

    return acquire(options);
  };

  return { ...connection, loans, dialect: { ...connection.dialect, createDriver: () => driver } };
}

const config = testConfig({ databaseUrl: 'lending://shop' });
const lendingSqlite = { ...sqlite, schemes: ['lending'], open };

/** A route whose ORM fails on the lent connection, with the error of the driver wrapped in its own. */
function withOrm(app: App, failure: Error): Route {
  const failing = (): Promise<never> => Promise.reject(new Error('Failed query', { cause: failure }));

  return route.get('/with-orm').handle(() => app.database.transaction(() => app.database.connection(failing)));
}

/** What the client reads, without the id of its request. */
async function answerOf(app: App, path: string): Promise<object> {
  const response = await client(app).get(path);
  const document = (await response.json()) as object;

  return {
    status: response.status,
    retryAfter: response.headers.get('Retry-After'),
    document: { ...document, instance: undefined },
  };
}

test('a duplicate gets the same answer with an ORM and without', async () => {
  const app = new App(config, [lendingSqlite]);
  const seats = app.storage.table('seats', z.object({ id: z.int(), number: z.int() }));
  const duplicate = Object.assign(new Error('UNIQUE constraint failed'), { errcode: 2067 });
  const withoutOrm = route.get('/without-orm').handle(async () => {
    await seats.create({ number: 12 });
  });

  app.version(1, () => [withoutOrm, withOrm(app, duplicate)]);
  await sql`CREATE TABLE seats (id INTEGER PRIMARY KEY, number INTEGER UNIQUE)`.execute(app.database.queries);
  await seats.create({ number: 12 });

  const expected = await answerOf(app, '/v1/without-orm');

  expect(expected).toMatchObject({ status: 409 });
  expect(await answerOf(app, '/v1/with-orm')).toEqual(expected);
  await app.database.close();
});

test('a database that is cut gets the same answer with an ORM and without', async () => {
  const app = new App(config, [lendingSqlite]);
  const cut = Object.assign(new Error('The connection was cut.'), { errcode: 'ECONNRESET' });
  const withoutOrm = route.get('/without-orm').handle(() => Promise.reject(cut));

  app.version(1, () => [withoutOrm, withOrm(app, cut)]);

  const expected = await answerOf(app, '/v1/without-orm');

  expect(expected).toMatchObject({ status: 503, retryAfter: null });
  expect(await answerOf(app, '/v1/with-orm')).toEqual(expected);
  await app.database.close();
});
