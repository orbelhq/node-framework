import { expect, test } from 'bun:test';

import * as facade from '../../src/middleware/index.ts';

test('the module middleware exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['cors', 'throttle']);
});
