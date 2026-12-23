import { expect, test } from 'bun:test';

import * as facade from '../../src/domain/index.ts';

test('the module domain exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['NotFoundError', 'RefusedError']);
});
