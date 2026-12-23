import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { Storage } from '../../src/store/storage.ts';

const Tag = z.object({ id: z.int(), names: z.array(z.string()) });

test('a table reads and writes the fields of its model', async () => {
  const database = new Database('sqlite::memory:');

  await database.queries.schema.createTable('tags').addColumn('id', 'integer').addColumn('names', 'json').execute();
  await database.queries.insertInto('tags').values({ id: 1, names: '["a"]' }).execute();

  expect(await new Storage(database).table('tags', Tag).find(1)).toEqual({ id: 1, names: ['a'] });
});
