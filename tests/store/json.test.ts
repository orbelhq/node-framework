import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { JsonTables } from '../../src/store/json.ts';
import { Storage } from '../../src/store/storage.ts';

const Tag = z.object({ id: z.int(), name: z.string() });

function newFolder(): string {
  const folder = join(tmpdir(), `orbel-${randomUUID()}`);

  mkdirSync(folder);

  return folder;
}

test('a table is a readable file, where a deleted row keeps its id', async () => {
  const folder = newFolder();
  const tags = new Storage(new JsonTables(folder)).table('tags', Tag);

  await tags.create({ name: 'blue' });
  await tags.create({ name: 'red' });
  await tags.delete(2);

  expect(readFileSync(join(folder, 'tags.json'), 'utf8')).toBe(
    '{\n  "1": {\n    "name": "blue"\n  },\n  "2": null\n}\n',
  );
  expect((await tags.create({ name: 'green' })).id).toBe(3);
});

test('no write is lost, whatever the number at the same time', async () => {
  const storage = new Storage(new JsonTables(newFolder()));
  const names = Array.from({ length: 20 }, (_none, index) => ({ name: String(index) }));

  await Promise.all(names.map((values) => storage.table('tags', Tag).create(values)));

  expect((await storage.table('tags', Tag).paginate({ number: 1, size: 100 })).meta.total).toBe(20);
});

test('a file that is not JSON is an error that names it', async () => {
  const folder = newFolder();

  writeFileSync(join(folder, 'tags.json'), '{');

  const tags = new Storage(new JsonTables(folder)).table('tags', Tag);

  await expect(tags.find(1)).rejects.toThrow('The file tags.json of the storage is not JSON.');
});
