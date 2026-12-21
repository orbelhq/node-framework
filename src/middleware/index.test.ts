import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the module middleware exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['compress', 'cors', 'throttle']);
});
