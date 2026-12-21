import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the module headers exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['gzipTag', 'resourceTag', 'setHeaders']);
});
