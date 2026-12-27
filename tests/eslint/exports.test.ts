import { expect, test } from 'bun:test';

import * as facade from '../../src/eslint/exports.ts';

test('@orbel/framework/eslint exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['limits', 'project']);
});
