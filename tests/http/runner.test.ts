import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { writeMigration } from '../../src/database/index.ts';
import { App } from '../../src/http/index.ts';
import { RouteRunner } from '../../src/http/runner.ts';
import { IdempotencyKeys, keysTable } from '../../src/idempotency/index.ts';
import { created, route, type RouteList } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';
import { failuresOf } from './failures.ts';

const Order = z.object({ id: z.int(), name: z.string() });

async function newApp(): Promise<App> {
  const app = new App(testConfig());

  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  writeMigration(folder, 'create_idempotency_keys', keysTable(app.database.driver));
  await app.database.migrate(folder);
  await sql`CREATE TABLE orders (id INTEGER PRIMARY KEY, name TEXT)`.execute(app.database.queries);

  return app.routes(ordersRoutes);
}

function ordersRoutes(app: App): RouteList {
  const { database } = app;
  const create = route
    .post('/orders')
    .body(z.object({ name: z.string() }))
    .creates(Order);
  const ping = route.post('/pings').requireSession(app.sessions(z.object({})));

  return [
    create.idempotent().handle(async ({ body }) => {
      const id = await database.insertedId(database.queries.insertInto('orders').values(body));

      return created({ id, ...body });
    }),
    ping.idempotent().handle(() => undefined),
  ];
}

const key = { 'Idempotency-Key': 'a' };

test('a request sent twice writes one row, with a database taken before its transaction', async () => {
  const calls = client(await newApp());
  const first = await calls.post('/orders', { name: 'a' }, key);
  const second = await calls.post('/orders', { name: 'a' }, key);

  expect([first.status, second.status]).toEqual([201, 201]);
  expect(second.headers.get('Location')).toBe('/orders/1');
  expect(await second.json()).toEqual({ data: { id: 1, name: 'a' } });
  expect((await calls.post('/orders', { name: 'b' }, key)).status).toBe(422);
  expect((await calls.post('/orders', { name: 'b' })).status).toBe(400);
});

test('requests at once with one key write one row', async () => {
  const app = await newApp();
  const calls = client(app);
  const answers = await Promise.all([1, 2, 3].map(() => calls.post('/orders', { name: 'a' }, key)));
  const kept = await sql`SELECT * FROM orders`.execute(app.database.queries);

  expect(answers.every(({ status }) => status === 201 || status === 409)).toBe(true);
  expect(kept.rows).toHaveLength(1);
});

test('a client is signed in before it gets an answer kept for it', async () => {
  const app = await newApp();
  const calls = client(app);
  const { token } = await app.sessions(z.object({})).start('1', {});
  const signed = { ...key, Authorization: `Bearer ${token}` };

  expect((await calls.post('/pings', undefined, signed)).status).toBe(204);
  expect((await calls.post('/pings', undefined, signed)).status).toBe(204);
  expect((await calls.post('/pings', undefined, key)).status).toBe(401);
});

test('the expired keys are deleted when a route is idempotent', async () => {
  const app = await newApp();

  await sql`INSERT INTO idempotency_keys VALUES ('k', 'f', '', 'x', 1)`.execute(app.database.queries);
  await app.prune();
  expect((await sql`SELECT * FROM idempotency_keys`.execute(app.database.queries)).rows).toEqual([]);
  // Without such a route, the project has no table of keys.
  await new App(testConfig()).prune();
});

test('an API whose idempotent route has no table does not start', async () => {
  await (await newApp()).open();
  await expect(new App(testConfig()).routes(ordersRoutes).open()).rejects.toThrow('orbel make migration idempotency');
  // Without such a route, it needs no table.
  await new App(testConfig()).open();
});

test('a route that is not idempotent reads no key', async () => {
  const { database, logger } = new App(testConfig());
  const keys = new IdempotencyKeys(database, 1, logger);
  const plain = route
    .get('/a')
    .returns(z.string())
    .handle(() => 'a');
  const runner = new RouteRunner(plain, { findRead: () => plain, keys, failures: failuresOf([]) });
  const request = new Request('http://localhost/a', { headers: key });
  const answer = await runner.run({ request, url: new URL(request.url), id: '', address: '', params: {} });

  expect(await answer.json()).toEqual({ data: 'a' });
});

test('an API without the table of its idempotent routes does not start', async () => {
  await expect((await newApp()).open()).resolves.toBeUndefined();
  await expect(new App(testConfig()).open()).resolves.toBeUndefined();
  await expect(new App(testConfig()).routes(ordersRoutes).open()).rejects.toThrow('POST /orders is idempotent');
});

function changesRoutes(): RouteList {
  return [
    route
      .put('/compared')
      .precondition()
      .handle(({ precondition }) => {
        precondition.version(3);
      }),
    route
      .put('/forgotten')
      .precondition()
      .handle(() => undefined),
  ];
}

test('a handler that never compares If-Match answers a 500, not a success', async () => {
  const calls = client(new App(testConfig({ writeLog: () => undefined })).routes(changesRoutes));
  const statusOf = async (path: string, headers = {}): Promise<number> =>
    (await calls.put(path, undefined, headers)).status;

  expect(await statusOf('/compared', { 'If-Match': '"3"' })).toBe(204);
  expect(await statusOf('/forgotten', { 'If-Match': '"3"' })).toBe(500);
  expect(await statusOf('/forgotten')).toBe(204);
});
