import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { App } from '../../src/http/app.ts';
import { job, type JobList, type Jobs } from '../../src/jobs/index.ts';
import { Logger } from '../../src/log/index.ts';
import { route, type RouteList } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';
import { createJobsTables } from '../jobs/tables.ts';

const Order = z.object({ id: z.int(), email: z.string() });
const Receipt = z.object({ email: z.email() });
const receipt = job('orders.send_receipt', Receipt);

// The service enqueues the job, and the handler of the job calls the service.
class OrderService {
  readonly sent: string[] = [];
  readonly #jobs: Jobs<typeof receipt>;

  constructor(jobs: Jobs<typeof receipt>) {
    this.#jobs = jobs;
  }

  async place(email: string): Promise<void> {
    await this.#jobs.enqueue('orders.send_receipt', { email });
  }

  send(email: string, id: string): void {
    this.sent.push(`${email} ${id}`);
  }
}

function receiptJobs(app: App): JobList {
  const orders = new OrderService(app.queue(receipt));

  return [
    receipt.handle(({ email }, { id }) => {
      orders.send(email, id);
    }),
  ];
}

function ordersRoutes(app: App, jobs: Jobs<typeof receipt>): RouteList {
  const orders = app.storage.table('orders', Order);

  return [
    route
      .post('/orders')
      .body(z.object({ email: z.string() }))
      .handle(async ({ body }) => {
        await app.storage.transaction(async () => {
          await orders.create(body);
          await jobs.enqueue('orders.send_receipt', body);
        });
      }),
  ];
}

async function createTables({ database }: App): Promise<void> {
  await createJobsTables(database);
  await sql`CREATE TABLE orders (id INTEGER PRIMARY KEY, email TEXT)`.execute(database.queries);
}

async function newApp(lines: string[] = []): Promise<App> {
  const app = new App(testConfig({ logger: new Logger('debug', (line) => lines.push(line)) }));
  const jobs = app.queue(receipt);

  await createTables(app);

  return app.routes(() => ordersRoutes(app, jobs));
}

async function countsOf({ database }: App): Promise<readonly number[]> {
  const orders = await sql`SELECT id FROM orders`.execute(database.queries);
  const jobs = await sql`SELECT id FROM orbel_jobs`.execute(database.queries);

  return [orders.rows.length, jobs.rows.length];
}

test('a job is stored with the row that needs it', async () => {
  const app = await newApp();

  expect((await client(app).post('/orders', { email: 'ada@example.com' })).status).toBe(204);
  expect(await countsOf(app)).toEqual([1, 1]);
});

test('a transaction that fails after the job was enqueued leaves neither the row nor the job', async () => {
  const app = new App(testConfig());
  const jobs = app.queue(receipt);

  await createTables(app);

  const orders = app.storage.table('orders', Order);
  const failing = app.storage.transaction(async () => {
    await orders.create({ email: 'ada@example.com' });
    await jobs.enqueue('orders.send_receipt', { email: 'ada@example.com' });
    throw new Error('stopped');
  });

  await expect(failing).rejects.toThrow('stopped');
  expect(await countsOf(app)).toEqual([0, 0]);
});

test('a wrong payload stores neither the row nor the job, and the log never holds it', async () => {
  const lines: string[] = [];
  const app = await newApp(lines);

  expect((await client(app).post('/orders', { email: 'secret' })).status).toBe(500);
  expect(await countsOf(app)).toEqual([0, 0]);
  expect(lines.join('')).toContain('The payload of orders.send_receipt does not follow its schema');
  expect(lines.join('')).not.toContain('secret');
});

test('an API that declares a job does not start without its tables', async () => {
  const app = new App(testConfig());

  await app.open();
  expect(app.jobs(receiptJobs)).toBe(app);
  await expect(app.open()).rejects.toThrow('npx orbel make migration jobs');
  await createJobsTables(app.database);
  await expect(app.open()).resolves.toBeUndefined();
});

test('a job takes the settings of the API, and its name is declared once', async () => {
  const app = new App(testConfig({ jobMaxAttempts: 2, jobLease: 9 }));

  await createJobsTables(app.database);
  await app.jobs(receiptJobs).queue(receipt).enqueue('orders.send_receipt', { email: 'ada@example.com' });

  const { rows } = await sql`SELECT max_attempts, lease_ms FROM orbel_jobs`.execute(app.database.queries);

  expect(rows).toEqual([{ max_attempts: 2, lease_ms: 9000 }]);
  expect(() => app.jobs(receiptJobs)).toThrow('The job orders.send_receipt is declared twice.');
});

test('two versions of an API build the same service, and its job is declared once', async () => {
  const app = new App(testConfig());
  const orders = (one: App): RouteList => [
    route.post('/orders').handle(() => new OrderService(one.queue(receipt)).place('ada@example.com')),
  ];

  await createJobsTables(app.database);
  app.jobs(receiptJobs).version(1, orders).version(2, orders);
  await expect(app.open()).resolves.toBeUndefined();
  expect((await client(app).post('/v2/orders', {})).status).toBe(204);
});

test('a job that a service enqueues needs a handler', async () => {
  const app = new App(testConfig());

  await createJobsTables(app.database);
  app.queue(receipt);
  await expect(app.open()).rejects.toThrow('The job orders.send_receipt has no handler');
});
