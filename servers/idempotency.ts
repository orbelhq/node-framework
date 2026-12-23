// The idempotent routes on a real server, PostgreSQL or MySQL, that DATABASE_URL names.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sql } from 'kysely';
import { z } from 'zod';

import { App, route } from '@orbel/framework';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { client, testConfig } from '@orbel/framework/testing';

const app = new App(testConfig({ databaseUrl: String(process.env['DATABASE_URL']) }), [postgres, mysql]);
const { queries, driver } = app.database;
const Payment = z.object({ id: z.int(), cents: z.int() });
const payments = app.storage.table('payments', Payment);

await sql`DROP TABLE IF EXISTS idempotency_keys`.execute(queries);
await sql`DROP TABLE IF EXISTS payments`.execute(queries);
await sql`CREATE TABLE idempotency_keys
  (id VARCHAR(64) PRIMARY KEY, fingerprint VARCHAR(64) NOT NULL, owner VARCHAR(32) NOT NULL, response TEXT NOT NULL,
  expires_at BIGINT NOT NULL)`.execute(queries);
await sql`CREATE TABLE payments (id ${sql.raw(driver.columns.id)}, cents INT)`.execute(queries);

app.routes(() => [
  route
    .post('/payments')
    .body(z.object({ cents: z.int() }))
    .returns(Payment)
    .idempotent()
    .handle(async ({ body }) => {
      const payment = await payments.create(body);

      if (body.cents === 0) {
        throw new Error('stopped');
      }

      return payment;
    }),
]);

const calls = client(app);

async function pay(cents: number, key: string): Promise<number> {
  return (await calls.post('/payments', { cents }, { 'Idempotency-Key': key })).status;
}

async function total(): Promise<number> {
  return (await payments.paginate({ number: 1, size: 1 })).meta.total;
}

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

await app.close();
