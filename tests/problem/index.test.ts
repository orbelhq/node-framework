import { expect, test } from 'bun:test';

import * as facade from '../../src/problem/index.ts';

test('the module problem exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['Problem']);
});
