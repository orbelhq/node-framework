import { expect, test } from 'bun:test';

import * as facade from '../../src/http/index.ts';

test('the module http exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['App', 'problemResponse']);
});
