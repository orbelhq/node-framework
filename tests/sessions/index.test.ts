import { expect, test } from 'bun:test';

import * as facade from '../../src/sessions/index.ts';

test('the module sessions exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['Sessions', 'hasSessionCookie']);
});
