import { expect, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import { type DatabaseDriver, upsertOnConflict } from '../../src/database/driver.ts';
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
