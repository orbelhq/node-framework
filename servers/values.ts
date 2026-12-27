// The values that a query reads and writes, on each server: `tests/database/sqlite-file.test.ts` has those of SQLite.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { sql } from 'kysely';

import { ConflictError } from '@orbel/framework/data';
import { Database } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';

const url = String(process.env['DATABASE_URL']);
const database = new Database(url, [postgres, mysql], { readUrl: url });
const { queries } = database;
const time = database.driver.name === 'mysql' ? 'DATETIME(3)' : 'TIMESTAMP(3)';

const heldAt = new Date('2026-12-27T10:11:12.345Z');
const seat = {
  id: 1,
  free: true,
  tags: JSON.stringify(['a', 'b']),
  count: 5_000_000_000,
  held_at: heldAt,
  day: '2026-12-27',
};
const read = { ...seat, tags: ['a', 'b'], held_at: heldAt.toISOString() };

before(async () => {
  await sql`DROP TABLE IF EXISTS value_seats`.execute(queries);
  await sql`CREATE TABLE value_seats (id INTEGER PRIMARY KEY, free BOOLEAN, tags JSON, count BIGINT,
    held_at ${sql.raw(time)}, day DATE)`.execute(queries);
  await queries.insertInto('value_seats').values(seat).execute();
});

await test('a row is read with the values of JavaScript, on the database and on its replica', async () => {
  for (const source of [database, database.replica]) {
    assert.deepEqual(await source.queries.selectFrom('value_seats').selectAll().execute(), [read]);
  }
});

await test('a time finds the row that has it, and a count is a number', async () => {
  const { total } = await queries
    .selectFrom('value_seats')
    .select(({ fn }) => fn.countAll().as('total'))
    .where('held_at', '=', heldAt)
    .executeTakeFirstOrThrow();

  assert.equal(total, 1);
});

await test('a query that a constraint refuses is a conflict', async () => {
  await assert.rejects(queries.insertInto('value_seats').values(seat).execute(), ConflictError);
});

after(async () => {
  await sql`DROP TABLE IF EXISTS value_seats`.execute(queries);
  await database.close();
});
