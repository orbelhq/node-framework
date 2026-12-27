import { type Generated, type Kysely, sql, SqliteAdapter } from 'kysely';
import { expect, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import type { DatabaseDriver } from '../../src/database/driver.ts';
import { heldRow } from '../../src/database/rows.ts';
import { sqlite } from '../../src/database/sqlite.ts';

type Seats = Record<'seats', { readonly id: Generated<number>; readonly name: string }>;

async function openWith(database: Database): Promise<() => Kysely<Record<string, Record<string, unknown>> & Seats>> {
  await sql`CREATE TABLE seats (id INTEGER PRIMARY KEY, name TEXT)`.execute(database.queries);
  await sql`INSERT INTO seats (id, name) VALUES (6, 'a')`.execute(database.queries);

  return () => database.queries.$extendTables<Seats>();
}

class WithoutReturning extends SqliteAdapter {
  override get supportsReturning(): boolean {
    return false;
  }
}

function openWithoutReturning(): ReturnType<DatabaseDriver['open']> {
  const connection = sqlite.open('sqlite::memory:');
  const { dialect } = connection;
  const like = {
    createAdapter: () => new WithoutReturning(),
    createDriver: dialect.createDriver.bind(dialect),
    createIntrospector: dialect.createIntrospector.bind(dialect),
    createQueryCompiler: dialect.createQueryCompiler.bind(dialect),
  };

  return { ...connection, dialect: like };
}

test.each<[string, DatabaseDriver['open']]>([
  ['with RETURNING', () => sqlite.open('sqlite::memory:')],
  ['without it', openWithoutReturning],
])('a new row gives its id, %s', async (_case, open) => {
  const database = new Database('other://shop', [{ ...sqlite, schemes: ['other'], open }]);
  const tables = await openWith(database);

  expect(await database.insertedId(tables().insertInto('seats').values({ name: 'b' }))).toBe(7);
});

test('a row is held as it is stored, and one that is missing is undefined', async () => {
  const database = new Database('sqlite::memory:');
  const tables = await openWith(database);
  const hold = (id: number): Promise<unknown> => database.transaction(() => database.hold(tables(), 'seats', id));

  expect([await hold(6), await hold(7)]).toEqual([{ id: 6, name: 'a' }, undefined]);
});

test('a row is not held without a transaction, whose end would release it', async () => {
  const database = new Database('sqlite::memory:');
  const tables = await openWith(database);

  await expect(heldRow({ driver: sqlite, tables: tables(), table: 'seats' }, 6)).rejects.toThrow(
    'call hold inside database.transaction',
  );
});
