// A project that installs the package: scripts/consumer.sh compiles it outside of this repository, then runs it.
import assert from 'node:assert/strict';

import { z } from 'zod';

import { App, created, pageOf, route, type RouteList } from '@orbel/framework';
import * as commands from '@orbel/framework/console';
import { Database } from '@orbel/framework/database';
import { RefusedError } from '@orbel/framework/domain';
import * as rules from '@orbel/framework/eslint';
import { job } from '@orbel/framework/jobs';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { answerOf, client, testConfig } from '@orbel/framework/testing';

const Payment = z.object({ id: z.int(), amount: z.int() });

/** Compiles only when the schemas type the handlers, and the columns the queries. */
export function listPayments({ database }: App): RouteList {
  const payments = database.queries.$extendTables<{ payments: { readonly id: number; readonly amount: number } }>();

  return [
    route
      .get('/payments')
      .returns(pageOf(Payment))
      .handle(({ page }) => database.page(payments.selectFrom('payments').selectAll().orderBy('id'), page)),
  ];
}

function payRoutes(): RouteList {
  return [
    route
      .post('/orders/{id:int}/payments')
      .body(Payment.pick({ amount: true }))
      .creates(Payment)
      .handle(({ params, body: { amount } }) => {
        if (amount === 0) {
          throw new RefusedError('A payment has an amount.');
        }

        return created({ id: params.id * 10, amount }, { location: `/v1/payments/${String(params.id * 10)}` });
      }),
  ];
}

// Under `--enable-source-maps`, a stack names the TypeScript of the package.
function hasMappedStack({ stack }: Error): boolean {
  return /node_modules\/@orbel\/framework\/src\/database\/\w+\.ts:\d+/.test(String(stack));
}

const app = new App(testConfig(), [postgres, mysql]).version(1, payRoutes);
const calls = client(app);
const receiptJob = job('payments.send_receipt', Payment);
const jobs = app.jobs(() => [receiptJob.handle(({ amount }) => amount)]).queue(receiptJob);
const paid = await calls.post('/v1/orders/7/payments', { amount: 5 });

assert.deepEqual([paid.status, paid.headers.get('Location')], [201, '/v1/payments/70']);
assert.deepEqual(await answerOf(paid, Payment), { id: 70, amount: 5 });
assert.equal((await calls.post('/v1/orders/7/payments', { amount: 0 })).status, 409);
await assert.rejects(app.open(), /npx orbel make migration jobs/);
await assert.rejects(jobs.enqueue('payments.send_receipt', { id: 7, amount: 0.5 }), /amount \(invalid_type\)/);
await new Database('sqlite::memory:').close();
assert.throws(() => new Database('none://'), hasMappedStack);
assert.ok(Object.keys(commands).length > 0 && Object.keys(rules).length > 0);
