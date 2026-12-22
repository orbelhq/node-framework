import { expect, test } from 'bun:test';

import * as facade from '../../src/server/index.ts';

test('the module server exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['run']);
});
