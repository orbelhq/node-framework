import { expect, test } from 'bun:test';
import { z } from 'zod';

import { JsonTables } from '../../src/store/json.ts';
import { Storage } from '../../src/store/storage.ts';

const Tag = z.object({ id: z.int() });
const storage = new Storage(new JsonTables('none'));

test.each(['Users', 'order-lines', '../users', '', '1a', 'a_'])('%p is no name of a table', (name) => {
  const open = (): unknown => storage.table(name, Tag);

  expect(open).toThrow('write it as order_lines');
});

test('a table that does not exist yet has no row', async () => {
  expect((await storage.table('order_lines', Tag).paginate({ number: 1, size: 20 })).rows).toEqual([]);
});
