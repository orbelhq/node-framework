import { expect, test } from 'bun:test';

import * as facade from '../../src/data/index.ts';

test('the module store exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'ConflictError',
    'Fake',
    'MissingRowError',
    'Page',
    'Seeder',
    'Storage',
    'TakenError',
    'Uploads',
    'found',
    'sorted',
  ]);
});
