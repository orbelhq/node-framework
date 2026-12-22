import { expect, test } from 'bun:test';

import * as facade from '../../src/cache/index.ts';

test('the module cache exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['Cache']);
});
