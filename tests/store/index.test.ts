import { expect, test } from 'bun:test';

import * as facade from '../../src/store/index.ts';

test('the module store exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'ConflictError',
    'Fake',
    'JsonTables',
    'MissingRowError',
    'Page',
    'Seeder',
    'SqlTables',
    'Storage',
    'TakenError',
    'Uploads',
  ]);
});
