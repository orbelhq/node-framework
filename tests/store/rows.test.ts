import { expect, test } from 'bun:test';

import type { Rows, Tables } from '../../src/store/rows.ts';

test('the tables of a storage open by name', () => {
  const opened: string[] = [];
  const tables: Tables = { open: (name) => ({ name: opened.push(name) }) as unknown as Rows };

  tables.open('users', {});
  expect(opened).toEqual(['users']);
});
