import { expect, test } from 'bun:test';

import * as facade from '../../src/console/index.ts';

test('the module console exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['orbel']);
});
