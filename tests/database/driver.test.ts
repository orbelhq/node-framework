import { setTimeout } from 'node:timers/promises';
import { expect, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import { type DatabaseDriver, Renewal, upsertOnConflict } from '../../src/database/driver.ts';
import { sqlite } from '../../src/database/sqlite.ts';

test('SQLite is a driver', () => {
  const driver: DatabaseDriver = sqlite;

  expect([driver.name, driver.schemes, driver.openForScripts]).toEqual(['sqlite', ['sqlite'], undefined]);
});

test('an insertion changes the row that has its id, or leaves it alone', () => {
  const { queries } = new Database('sqlite::memory:');
  const insertion = queries.insertInto('sessions').values({ id: 'a' });
  const texts = [{ content: 'b' }, {}].map((update) => upsertOnConflict(insertion, update).compile().sql);

  expect(texts).toEqual([
    'insert into "sessions" ("id") values (?) on conflict ("id") do update set "content" = ?',
    'insert into "sessions" ("id") values (?) on conflict ("id") do nothing',
  ]);
});

test('a renewal ends the connections opened before it, at most every second', async () => {
  const renewal = new Renewal();
  const [before, after] = [{}, {}];

  renewal.opened(before);
  await setTimeout(5);
  expect(renewal.isOver(before)).toBe(false);
  renewal.renew();
  renewal.opened(after);
  await setTimeout(5);
  renewal.renew();
  expect([before, after].map((connection) => renewal.isOver(connection))).toEqual([true, false]);
});
