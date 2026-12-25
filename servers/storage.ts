// The tables and the migrations on a real server, PostgreSQL or MySQL, that DATABASE_URL names. `bun run check` uses
// SQLite; CI runs this file on both: `bun run servers`.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { sql } from 'kysely';
import { z } from 'zod';

import { Database } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { ConflictError, MissingRowError, Storage, TakenError } from '@orbel/framework/data';

const Order = z.object({
  id: z.int(),
  name: z.string(),
  paid: z.boolean(),
  total: z.number(),
  tags: z.array(z.string()),
  seat: z.string().nullable(),
  note: z.string().optional(),
  rank: z.int(),
  placed_at: z.iso.datetime({ offset: true }),
  day: z.iso.date(),
});

const jazz = {
  name: 'Jazz',
  paid: true,
  total: 9.5,
  tags: ['live', 'night'],
  seat: 'A1',
  rank: 1,
  placed_at: '2026-12-22T01:30:00+02:00',
  day: '2026-12-22',
};
const stored = { ...jazz, placed_at: '2026-12-21T23:30:00.000Z' };

const database = new Database(String(process.env['DATABASE_URL']), [postgres, mysql]);
const { name: server } = database.driver;
const key = server === 'mysql' ? 'INT AUTO_INCREMENT' : 'SERIAL';
const time = server === 'mysql' ? 'DATETIME(3)' : 'TIMESTAMPTZ';
const rank = server === 'mysql' ? '`rank`' : 'rank';
const createOrders = `CREATE TABLE orders (id ${key} PRIMARY KEY, name VARCHAR(80) NOT NULL UNIQUE,
  paid BOOLEAN NOT NULL, total DECIMAL(9, 2) NOT NULL, tags JSON NOT NULL, seat VARCHAR(9), note VARCHAR(80),
  ${rank} INTEGER NOT NULL, placed_at ${time} NOT NULL, day DATE NOT NULL);
CREATE INDEX orders_day ON orders (day);`;

function folderOf(files: Readonly<Record<string, string>>): string {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  for (const [name, script] of Object.entries(files)) {
    writeFileSync(join(folder, name), script);
  }

  return folder;
}

const orders = new Storage(database).table('orders', Order);
const tickets = new Storage(database).table('tickets', z.object({ id: z.uuid(), seat: z.string() }));

beforeEach(async () => {
  await sql`DROP TABLE IF EXISTS orders, tickets, half_done, migrations`.execute(database.queries);
  await database.migrate(folderOf({ '0001_orders.sql': createOrders }));
});

await test('a migration is applied once', async () => {
  const folder = folderOf({ '0001_orders.sql': createOrders, '0002_more.sql': 'CREATE TABLE half_done (id INTEGER)' });

  assert.deepEqual(await database.migrate(folder), ['0002_more.sql']);
  assert.deepEqual(await database.migrate(folder), []);
});

await test('of two processes that migrate at once, one applies each file', async () => {
  const folder = folderOf({ '0001_orders.sql': createOrders, '0002_more.sql': 'CREATE TABLE half_done (id INTEGER)' });
  const other = new Database(String(process.env['DATABASE_URL']), [postgres, mysql]);
  const applied = await Promise.all([database.migrate(folder), other.migrate(folder)]);

  await other.close();
  assert.deepEqual(applied.flat(), ['0002_more.sql']);
});

const indexed = `-- orbel:no-transaction
CREATE INDEX ${server === 'mysql' ? '' : 'CONCURRENTLY'} orders_rank ON orders (${rank})`;

await test('processes that migrate at once add an index outside a transaction, and one applies it', async () => {
  const folder = folderOf({ '0001_orders.sql': createOrders, '0002_index.sql': indexed, '0003_index.sql': 'SELECT 1' });
  const others = [1, 2, 3].map(() => new Database(String(process.env['DATABASE_URL']), [postgres, mysql]));
  const applied = await Promise.all([database, ...others].map((one) => one.migrate(folder)));

  await Promise.all(others.map((one) => one.close()));
  assert.deepEqual(applied.flat(), ['0002_index.sql', '0003_index.sql']);
});

// A transaction that wrote the table keeps it from changing until its end, 7 seconds later.
function holdOrders(): Promise<void> {
  return database.queries.transaction().execute(async (transaction) => {
    await transaction.updateTable('orders').set({ paid: true }).execute();
    await setTimeout(7000);
  });
}

await test('a file outside a transaction gives up a table that others use, and is applied later', async () => {
  const folder = folderOf({ '0002_side.sql': '-- orbel:no-transaction\nALTER TABLE orders ADD side INTEGER' });
  const holding = holdOrders();

  await setTimeout(200);

  await assert.rejects(database.migrate(folder), /0002_side\.sql: .*lock.* timeout/i);
  await holding;
  assert.deepEqual(await database.migrate(folder), ['0002_side.sql']);
});

// MySQL has no such index: there, adding one holds the table as any other change does.
if (server !== 'mysql') {
  await test('an index added or dropped while others write waits for their transactions, however long', async () => {
    const dropped = '-- orbel:no-transaction\nDROP INDEX CONCURRENTLY orders_rank';
    const holding = holdOrders();

    await setTimeout(200);

    assert.equal((await database.migrate(folderOf({ '0002_index.sql': indexed, '0003_drop.sql': dropped }))).length, 2);
    await holding;
  });

  await test('a second statement beside such an index is refused, and nothing runs', async () => {
    const folder = folderOf({ '0002_index.sql': `${indexed};\nALTER TABLE orders ADD side INTEGER` });

    await assert.rejects(database.migrate(folder), /cannot run inside a transaction block/);
    assert.deepEqual(await database.migrate(folderOf({ '0002_index.sql': indexed })), ['0002_index.sql']);
  });
}

await test('a migration that fails is not recorded, and MySQL says what it keeps', async () => {
  const folder = folderOf({ '0002_wrong.sql': 'CREATE TABLE half_done (id INTEGER); INSERT INTO nowhere VALUES (1);' });
  const failure = await database.migrate(folder).catch(String);

  assert.match(String(failure), /0002_wrong\.sql: .*nowhere/);
  assert.equal(String(failure).includes('undo them'), server === 'mysql');
  assert.deepEqual(await database.migrations(folder), [{ name: '0002_wrong.sql', applied_at: null }]);
});

await test('every type of field comes back as it was given, a time in UTC', async () => {
  assert.deepEqual(await orders.create(jazz), { ...stored, id: 1 });
  assert.deepEqual(await orders.find(1), { ...stored, id: 1 });
});

await test('an id is a text when the domain gives it', async () => {
  const id = '0195f3a0-0000-7000-8000-000000000001';
  const type = server === 'mysql' ? 'CHAR(36)' : 'UUID';

  await sql.raw(`CREATE TABLE tickets (id ${type} PRIMARY KEY, seat VARCHAR(9) NOT NULL)`).execute(database.queries);

  assert.deepEqual(await tickets.create({ id, seat: 'A1' }), { id, seat: 'A1' });
  await assert.rejects(tickets.create({ id, seat: 'A2' }), TakenError);
  assert.deepEqual(await tickets.update(id, { seat: 'A3' }), { id, seat: 'A3' });
  assert.equal((await tickets.findMany([id])).size, 1);
  await tickets.delete(id);
  await assert.rejects(tickets.find(id), MissingRowError);
});

await test('a filter reads each type of field', async () => {
  await orders.create(jazz);

  const { seat, name, ...asked } = { ...jazz, tags: undefined, total: 9.5 };
  const found = [
    await orders.first({ where: asked }),
    await orders.first({ where: { seat } }),
    await orders.first({ where: { name, paid: false } }),
  ];

  assert.deepEqual(
    found.map((order) => order?.id),
    [1, 1, undefined],
  );
});

await test('a value is changed, and a nullable one cleared', async () => {
  await orders.create(jazz);

  assert.deepEqual(await orders.update(1, { seat: null, paid: false }), { ...stored, id: 1, seat: null, paid: false });
  assert.deepEqual([...(await orders.findMany([1, 2])).keys()], [1]);
});

await test('an id that no row has is missing, one larger than its column too', async () => {
  await assert.rejects(orders.find(9_999_999_999), MissingRowError);
  await assert.rejects(orders.update(9_999_999_999, { rank: 2 }), MissingRowError);
  await assert.rejects(orders.delete(9_999_999_999), MissingRowError);
});

await test('a unique value is taken for the check, and a conflict for the constraint', async () => {
  const checked = new Storage(database).table('orders', Order, { unique: ['name'] });

  await orders.create(jazz);
  await assert.rejects(checked.create(jazz), TakenError);
  await assert.rejects(orders.create(jazz), ConflictError);
});

const byName = new Storage(database).table('orders', Order, { unique: ['name'] });

await test('of two requests that take a value at once, one names the field', async () => {
  const results = await Promise.allSettled([byName.create(jazz), byName.create(jazz)]);
  const refused = results.filter(({ status }) => status === 'rejected');

  assert.equal(refused.length, 1);
  assert.ok((refused[0] as PromiseRejectedResult).reason instanceof TakenError);
});

await test('of two rules at once, the second gets what the first stored', async () => {
  const raise = orders.change.bind(orders, 1, ({ rank: current }) => ({ rank: current + 1 }));

  await orders.create(jazz);
  await Promise.all([raise(), raise(), raise(), raise()]);

  assert.equal((await orders.find(1)).rank, 5);
});

const raise = (id: number): Promise<unknown> => orders.change(id, ({ rank: current }) => ({ rank: current + 1 }));

/** Raises two orders in a transaction, and the second one in between by another request. Gives the outage, if any. */
async function raiseBoth(): Promise<string | undefined> {
  const [started, between] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const both = new Storage(database).transaction(async () => {
    await raise(1);
    started.resolve(undefined);
    await between.promise;
    await raise(2);
  });

  await started.promise;
  await raise(2);
  between.resolve(undefined);

  return both.then(
    () => undefined,
    (error: unknown) => database.outageOf(error),
  );
}

await test('a transaction that changes two rows keeps what another request stored in between', async () => {
  await orders.create(jazz);
  await orders.create({ ...jazz, name: 'Blues' });

  const outage = await raiseBoth();
  const ranks = [(await orders.find(1)).rank, (await orders.find(2)).rank];

  // MariaDB may refuse the transaction instead: nothing of it is stored, and the client sends its request again.
  assert.deepEqual([outage, ranks], outage === undefined ? [undefined, [2, 3]] : ['busy', [1, 2]]);
});

await test('a transaction stores its changes together, or none of them', async () => {
  const sell = async (): Promise<void> => {
    await orders.create(jazz);
    await orders.change(1, ({ rank: current }) => ({ rank: current + 1 }));
  };

  await new Storage(database).transaction(sell);
  assert.equal((await orders.find(1)).rank, 2);

  // The name is taken: the change before it goes too.
  const twice = new Storage(database).transaction(async () => {
    await orders.change(1, () => ({ rank: 9 }));
    await orders.create(jazz);
  });

  await assert.rejects(twice, ConflictError);
  assert.equal((await orders.find(1)).rank, 2);
});

await test('the pages of a sorted list never overlap', async () => {
  for (const name of ['a', 'b', 'c', 'd', 'e']) {
    await orders.create({ ...jazz, name });
  }

  await orders.delete(3);

  const first = await orders.paginate({ number: 1, size: 2 }, { sort: '-rank' });
  const second = await orders.paginate({ number: 2, size: 2 }, { sort: '-rank' });

  assert.deepEqual(
    [...first.rows, ...second.rows].map(({ id }) => id),
    [1, 2, 4, 5],
  );
  assert.equal(second.meta.total, 4);
});

await test('two statements in one text run on PostgreSQL only', async () => {
  const stacked = sql.raw(`SELECT 1; DROP TABLE orders`).execute(database.queries);

  assert.equal(await stacked.then(() => 'run').catch(() => 'refused'), server === 'mysql' ? 'refused' : 'run');
});

await database.close();
