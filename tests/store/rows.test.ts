import { MysqlAdapter, sql } from 'kysely';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Database, type DatabaseDriver } from '../../src/database/index.ts';
import { objectSchemaOf } from '../../src/validation/index.ts';
import { Columns } from '../../src/store/columns.ts';
import { Rows } from '../../src/store/rows.ts';

const { properties: fields } = objectSchemaOf(z.object({ id: z.int(), name: z.string() }));

async function newRows(database = new Database('sqlite::memory:')): Promise<Rows> {
  await sql`CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)`.execute(database.queries);

  return new Rows(database, { name: 'tags', columns: new Columns(fields, database.driver) });
}

test('what a constraint refuses is a conflict, and any other failure stays as it is', async () => {
  const rows = await newRows();
  const insert = (name: string | null): Promise<unknown> => rows.write(() => rows.insert({ name }));

  await insert('a');
  await expect(insert('a')).rejects.toThrow('conflicts with what is stored');
  await expect(insert(null)).rejects.toThrow('NOT NULL');
});

test('a write that fails leaves the row it held as it was', async () => {
  const rows = await newRows();

  await rows.insert({ name: 'a' });

  const failure = rows.locked(1, async (held) => {
    await held.update(1, { name: 'b' });
    throw new Error('stopped');
  });

  await expect(failure).rejects.toThrow('stopped');
  expect(await rows.find([1])).toEqual([{ id: 1, name: 'a' }]);
});

const { driver: sqlite } = new Database('sqlite::memory:');

/** SQLite, whose driver gives the last id as MySQL does, instead of the new row. */
const withoutReturning: DatabaseDriver = {
  ...sqlite,
  schemes: ['mysql'],
  open: () => {
    const { dialect, runScript } = sqlite.open('sqlite::memory:');

    return { runScript, dialect: Object.assign(dialect, { createAdapter: () => new MysqlAdapter() }) };
  },
};

test('a database that gives the last id finds the new row with it', async () => {
  const rows = await newRows(new Database('mysql://localhost', [withoutReturning]));

  expect(await rows.insert({ name: 'a' })).toEqual({ id: 1, name: 'a' });
});
