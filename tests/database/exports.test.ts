import { expect, test } from 'bun:test';

import * as facade from '../../src/database/exports.ts';

test('@orbel/framework/database exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['ConflictError', 'Database']);
});
