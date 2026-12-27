// The idempotent routes on a real server, PostgreSQL or MySQL, that DATABASE_URL names.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { sql } from 'kysely';
import type { PoolConnection } from 'mysql2';
import type { PoolClient } from 'pg';
import { z } from 'zod';

import { App, route } from '@orbel/framework';
import { Database } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { client, testConfig } from '@orbel/framework/testing';

import { writeMigration } from '../src/database/index.ts';
import { keysTable } from '../src/idempotency/index.ts';

// Its own database: the other files of this folder run at the same time, and one drops the table of the migrations.
const databaseUrl = new URL(String(process.env['DATABASE_URL']));
const own = `${databaseUrl.pathname.slice(1)}_idempotency`;
const shared = new Database(databaseUrl.href, [postgres, mysql]);

await sql`DROP DATABASE IF EXISTS ${sql.id(own)}`.execute(shared.queries);
await sql`CREATE DATABASE ${sql.id(own)}`.execute(shared.queries);
await shared.close();
databaseUrl.pathname = own;

const app = new App(testConfig({ databaseUrl: databaseUrl.href }), [postgres, mysql]);
const { queries, driver } = app.database;
const Payment = z.object({ id: z.int(), cents: z.int() });

await sql`CREATE TABLE payments (id ${sql.raw(driver.columns.id)}, cents INT)`.execute(queries);

const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

writeMigration(folder, 'create_idempotency_keys', keysTable(driver));

// `import` would have the compiler read the declarations of Drizzle, which TypeScript 6 refuses: `skipLibCheck` is off.
const load = createRequire(import.meta.url);
const { drizzle } = load(driver.name === 'mysql' ? 'drizzle-orm/mysql2' : 'drizzle-orm/node-postgres') as {
  drizzle: (options: { readonly client: object }) => { execute(statement: string): Promise<unknown> };
};

/** Writes a payment with an ORM, on the connection of the transaction that runs. */
function payWithOrm(): Promise<unknown> {
  const statement = 'INSERT INTO payments (cents) VALUES (9)';

  return driver.name === 'mysql'
    ? app.database.connection((connection: PoolConnection) =>
        drizzle({ client: connection.promise() }).execute(statement),
      )
    : app.database.connection((client: PoolClient) => drizzle({ client }).execute(statement));
}

app.routes(() => [
  route
    .post('/payments')
    .body(z.object({ cents: z.int() }))
    .returns(Payment)
    .idempotent()
    .handle(async ({ body }) => {
      const id = await app.database.insertedId(app.database.queries.insertInto('payments').values(body));

      if (body.cents === 0) {
        await payWithOrm();

        throw new Error('stopped');
      }

      return { id, ...body };
    }),
]);

const calls = client(app);

async function pay(cents: number, key: string): Promise<number> {
  return (await calls.post('/payments', { cents }, { 'Idempotency-Key': key })).status;
}

async function total(): Promise<number> {
  return (await queries.selectFrom('payments').select('id').execute()).length;
}

await test('the API starts once the migration of its table is applied', async () => {
  await assert.rejects(app.open(), /orbel make migration idempotency/);
  await app.database.migrate(folder);
  await app.open();
});

await test('the requests that share a key write one row', async () => {
  const statuses = await Promise.all(Array.from({ length: 8 }, () => pay(5, 'a')));

  assert.deepEqual(
    statuses.filter((status) => status !== 200 && status !== 409),
    [],
  );
  assert.deepEqual([await pay(5, 'a'), await pay(6, 'a'), await total()], [200, 422, 1]);
});

await test('an error writes nothing, and its key serves again', async () => {
  assert.deepEqual([await pay(0, 'b'), await total(), await pay(7, 'b'), await total()], [500, 1, 200, 2]);
});

await test('a request that still runs says what is left of its lease, and a kept answer that it is one', async () => {
  const soon = Math.floor(Date.now() / 1000) + 40;

  await pay(5, 'c');

  const kept = await calls.post('/payments', { cents: 5 }, { 'Idempotency-Key': 'c' });

  await sql`UPDATE idempotency_keys SET response = '', owner = 'other', expires_at = ${soon}`.execute(queries);

  const running = await calls.post('/payments', { cents: 5 }, { 'Idempotency-Key': 'c' });
  const left = Number(running.headers.get('Retry-After'));

  assert.deepEqual([kept.headers.get('Idempotent-Replayed'), running.status], ['true', 409]);
  assert.ok(left > 30 && left <= 40, `Retry-After: ${String(left)}`);
});

await test('the table keeps an answer over 64 KB', async () => {
  const response = 'a'.repeat(100_000);

  await sql`UPDATE idempotency_keys SET response = ${response}`.execute(queries);
  await assert.doesNotReject(app.open());
});

await app.close();
