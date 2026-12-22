import { expect, test } from 'bun:test';
import { z } from 'zod';

import { testConfig } from '../../src/testing/index.ts';
import { databaseOf, storageOf } from '../../src/http/storage.ts';

const Tag = z.object({ id: z.int(), name: z.string() });

test('the tables are in JSON files, whether there is a database or not', async () => {
  const config = testConfig({ databaseUrl: 'sqlite::memory:' });
  const tags = storageOf(config, databaseOf(config, [])).table('tags', Tag);

  expect(await tags.create({ name: 'a' })).toEqual({ id: 1, name: 'a' });
  expect(databaseOf(testConfig(), [])).toBeUndefined();
});

test('the tables are in the database when the settings say so', async () => {
  const config = testConfig({ databaseUrl: 'sqlite::memory:', storesInDatabase: true });
  const build = (): unknown => storageOf(config, undefined);

  await expect(storageOf(config, databaseOf(config, [])).table('tags', Tag).find(1)).rejects.toThrow('no such table');
  expect(build).toThrow('needs the DATABASE_URL');
});
