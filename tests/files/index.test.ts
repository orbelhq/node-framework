import { expect, test } from 'bun:test';

import * as facade from '../../src/files/index.ts';

test('the module files exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['PrivateFiles', 'Uploads', 'withTrueType']);
});
