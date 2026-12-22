import { expect, test } from 'bun:test';

import * as facade from '../../src/mysql/index.ts';

test('the module mysql exports its driver only', () => {
  expect(Object.keys(facade)).toEqual(['mysql']);
});
