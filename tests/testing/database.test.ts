import { SqliteDialect } from 'kysely';
import { expect, test } from 'bun:test';

import type { DatabaseDriver } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { renewDatabase, testDatabaseUrl } from '../../src/testing/database.ts';

test('the tests of a server have their own database, and those of SQLite are in memory', () => {
  const urls = [
    undefined,
    'sqlite:storage/database.sqlite',
    'mysql://ada:a%2Fb@db:3306/shop',
    'postgres://db/shop?a=b',
  ];

  expect(urls.map(testDatabaseUrl)).toEqual([
    'sqlite::memory:',
    'sqlite::memory:',
    'mysql://ada:a%2Fb@db:3306/shop_test',
    'postgres://db/shop_test?a=b',
  ]);
});

/** A server that gives these answers in turn, and keeps the scripts that it received. */
function serverOf(name: string, answers: object[][]): { driver: DatabaseDriver; scripts: string[] } {
  const scripts: string[] = [];
  const statement = { reader: true, all: () => answers.shift() ?? [], run: () => ({ changes: 0, lastInsertRowid: 0 }) };
  const database = { prepare: () => ({ ...statement, iterate: () => [].values() }), close: () => undefined };
  const open: DatabaseDriver['open'] = () => ({
    dialect: new SqliteDialect({ database }),
    runScript: (_queries, script) => Promise.resolve(void scripts.push(script)),
  });

  return { driver: { ...sqlite, name, schemes: [name], open }, scripts };
}

test.each([['postgres'], ['mysql']])('%s erases the database of the tests', async (name) => {
  const { driver, scripts } = serverOf(name, [[{ name: 'shop_test' }], [{ script: 'DROP everything' }]]);

  await renewDatabase(driver, `${name}://db/shop_test`);
  expect(scripts).toEqual(['DROP everything']);
});

test.each([[[{ name: 'shop' }]], [[]]])('no other database is erased: %j', async (opened) => {
  const { driver, scripts } = serverOf('postgres', [opened]);

  await expect(renewDatabase(driver, 'postgres://db/shop')).rejects.toThrow('whose name ends with _test');
  expect(scripts).toEqual([]);
});

test('the database of SQLite is new already', async () => {
  const { driver, scripts } = serverOf('sqlite', []);

  await renewDatabase(driver, 'sqlite::memory:');
  expect(scripts).toEqual([]);
});
