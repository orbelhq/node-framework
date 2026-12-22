import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the module store exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'ConflictError',
    'JsonTables',
    'MissingRowError',
    'Page',
    'SqlTables',
    'Storage',
    'TakenError',
  ]);
});
