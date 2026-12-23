import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { Storage } from '../../src/store/storage.ts';
import type { Table } from '../../src/store/table.ts';

const Tag = z.object({ id: z.int(), names: z.array(z.string()) });

test('a table reads and writes the fields of its model', async () => {
  const database = new Database('sqlite::memory:');

  await database.queries.schema.createTable('tags').addColumn('id', 'integer').addColumn('names', 'json').execute();
  await database.queries.insertInto('tags').values({ id: 1, names: '["a"]' }).execute();

  expect(await new Storage(database).table('tags', Tag).find(1)).toEqual({ id: 1, names: ['a'] });
});

const jazz = { names: ['jazz'] };

async function openTags(): Promise<Storage> {
  const storage = new Storage(new Database('sqlite::memory:'));

  await sql`CREATE TABLE tags (id INTEGER PRIMARY KEY, names JSON)`.execute(storage.queries);

  return storage;
}

function tagsOf(storage: Storage): Table<z.infer<typeof Tag>> {
  return storage.table('tags', Tag);
}

test('a transaction stores its changes together, those of a query and of a held row included', async () => {
  const storage = await openTags();

  const id = await storage.transaction(async (stored) => {
    const tag = await tagsOf(stored).create(jazz);

    await tagsOf(stored).change(tag.id, ({ names }) => ({ names: [...names, 'live'] }));
    await sql`INSERT INTO tags (id, names) VALUES (9, '[]')`.execute(stored.queries);

    return tag.id;
  });

  expect((await tagsOf(storage).find(id)).names).toEqual(['jazz', 'live']);
  expect((await tagsOf(storage).find(9)).names).toEqual([]);
});

test('a transaction that throws stores nothing, nor the one inside it', async () => {
  const storage = await openTags();

  const refused = storage.transaction(async (outer) => {
    await tagsOf(outer).create(jazz);
    await outer.transaction((inner) => tagsOf(inner).create(jazz));
    throw new Error('sold out');
  });

  await expect(refused).rejects.toThrow('sold out');
  await expect(tagsOf(storage).find(1)).rejects.toMatchObject({ name: 'MissingRowError' });
});
