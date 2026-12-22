import { expect, test } from 'bun:test';

import * as facade from '../../src/docs/index.ts';

test('the module docs exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['docsPage', 'docsScript']);
});
