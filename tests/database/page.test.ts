import { sql } from 'kysely';
import { expect, test } from 'bun:test';

import { Database, type Source } from '../../src/database/database.ts';
import type { DatabaseDriver, Queries } from '../../src/database/driver.ts';
import { Page, pageMeta } from '../../src/database/page.ts';
import { sqlite } from '../../src/database/sqlite.ts';

async function fill(queries: Queries, last: number): Promise<void> {
  await sql`CREATE TABLE seats (id INTEGER PRIMARY KEY)`.execute(queries);

  for (let id = 1; id <= last; id += 1) {
    await sql`INSERT INTO seats (id) VALUES (${id})`.execute(queries);
  }
}

test.each([
  [0, 1],
  [20, 1],
  [21, 2],
])('%d rows make %d pages', (total, last) => {
  expect(pageMeta({ number: 1, size: 20 }, total)).toEqual({ page: 1, per_page: 20, total, last_page: last });
});

test('a converted page keeps its position', () => {
  const meta = pageMeta({ number: 2, size: 2 }, 5);

  expect(new Page([1, 2], meta).map((rank) => `#${String(rank)}`)).toEqual(new Page(['#1', '#2'], meta));
});

const server: DatabaseDriver = {
  ...sqlite,
  schemes: ['server'],
  open: () => sqlite.open('sqlite::memory:'),
  openReplica: () => sqlite.open('sqlite::memory:'),
};

test('a page has its rows and counts the others, on the database as on its replica', async () => {
  const database = new Database('server://main', [server], { readUrl: 'server://replica' });
  const idsOf = async (source: Source, number: number): Promise<unknown> => {
    const rows = source.queries.selectFrom('seats').selectAll().where('id', '>', 1).orderBy('id', 'desc');
    const { rows: kept, meta } = await source.page(rows, { number, size: 2 });

    return [kept.map(({ id }) => id), meta.total, meta.last_page];
  };

  await fill(database.queries, 4);
  await fill(database.replica.queries, 2);

  expect([await idsOf(database, 1), await idsOf(database, 2), await idsOf(database, 3)]).toEqual([
    [[4, 3], 3, 2],
    [[2], 3, 2],
    [[], 3, 2],
  ]);
  expect(await idsOf(database.replica, 1)).toEqual([[2], 1, 1]);
});

test('the rows of a query that groups them are the ones counted', async () => {
  const database = new Database('sqlite::memory:');

  await fill(database.queries, 5);

  const rows = database.queries
    .selectFrom('seats')
    .select(sql<number>`id % 2`.as('side'))
    .groupBy('side')
    .orderBy('side');

  expect(await database.page(rows, { number: 1, size: 9 })).toMatchObject({
    rows: [{ side: 0 }, { side: 1 }],
    meta: { total: 2 },
  });
});
