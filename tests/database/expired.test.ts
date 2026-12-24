import { expect, test } from 'bun:test';
import { sql } from 'kysely';

import { Database } from '../../src/database/database.ts';
import { deleteExpiredRows } from '../../src/database/expired.ts';

const now = Math.floor(Date.now() / 1000);

async function newDatabase(rows: number): Promise<Database> {
  const database = new Database('sqlite::memory:');

  await sql`CREATE TABLE marks (id TEXT PRIMARY KEY, expires_at BIGINT NOT NULL)`.execute(database.queries);
  await sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${rows})
    INSERT INTO marks SELECT 'old ' || i, ${now} FROM n`.execute(database.queries);
  await sql`INSERT INTO marks VALUES ('live', ${now + 60})`.execute(database.queries);

  return database;
}

async function idsOf({ queries }: Database): Promise<readonly unknown[]> {
  return (await queries.selectFrom('marks').select('id').execute()).map(({ id }) => id);
}

test.each([0, 1, 1000, 2500])('%d expired rows leave, and the others stay', async (rows) => {
  const database = await newDatabase(rows);

  await deleteExpiredRows(database.queries, 'marks');
  expect(await idsOf(database)).toEqual(['live']);
});

test('no query deletes more than 1,000 rows', async () => {
  const database = await newDatabase(2500);

  await sql`CREATE TRIGGER counting AFTER DELETE ON marks
    WHEN (SELECT count(*) FROM marks) < 1501 BEGIN SELECT RAISE(ABORT, 'too many'); END`.execute(database.queries);
  await expect(deleteExpiredRows(database.queries, 'marks')).rejects.toThrow('too many');
  // The first query is kept, and the second one alone is undone.
  expect(await idsOf(database)).toHaveLength(1501);
});

test('a row that is written again in the meantime stays', async () => {
  const database = await newDatabase(3);
  // The rows are found first, then this one is renewed, as the database answers in order.
  const deleting = deleteExpiredRows(database.queries, 'marks');
  const renewing = sql`UPDATE marks SET expires_at = ${now + 60} WHERE id = 'old 3'`.execute(database.queries);

  await Promise.all([deleting, renewing]);
  expect(await idsOf(database)).toEqual(['live', 'old 3']);
});

test('rows that a transaction still sees, once another instance deleted them, are not asked for again', async () => {
  const database = await newDatabase(1000);

  await sql`CREATE TRIGGER kept BEFORE DELETE ON marks BEGIN SELECT RAISE(IGNORE); END`.execute(database.queries);
  await deleteExpiredRows(database.queries, 'marks');
  expect(await idsOf(database)).toHaveLength(1001);
});

test('a database deletes the expired rows of the tables that it was told', async () => {
  const database = await newDatabase(3);

  await database.deleteExpired();
  expect(await idsOf(database)).toHaveLength(4);
  database.expires('marks');
  await database.deleteExpired();
  expect(await idsOf(database)).toEqual(['live']);
});
