// The migrations on a real server, PostgreSQL or MySQL, that DATABASE_URL names. `bun run check` uses SQLite; CI runs
// this file on both: `bun run servers`.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { sql } from 'kysely';

import { Database } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';

const database = new Database(String(process.env['DATABASE_URL']), [postgres, mysql]);
const { name: server } = database.driver;
const rank = server === 'mysql' ? '`rank`' : 'rank';
const createOrders = `CREATE TABLE orders (id INTEGER PRIMARY KEY, paid BOOLEAN, ${rank} INTEGER)`;

function folderOf(files: Readonly<Record<string, string>>): string {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  for (const [name, script] of Object.entries(files)) {
    writeFileSync(join(folder, name), script);
  }

  return folder;
}

beforeEach(async () => {
  await sql`DROP TABLE IF EXISTS orders, half_done, migrations`.execute(database.queries);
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

await test('two statements in one text run on PostgreSQL only', async () => {
  const stacked = sql.raw(`SELECT 1; DROP TABLE orders`).execute(database.queries);

  assert.equal(await stacked.then(() => 'run').catch(() => 'refused'), server === 'mysql' ? 'refused' : 'run');
});

await database.close();
