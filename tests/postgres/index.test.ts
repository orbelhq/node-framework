import { expect, test } from 'bun:test';

import * as facade from '../../src/postgres/index.ts';

test('the module postgres exports its driver only', () => {
  expect(Object.keys(facade)).toEqual(['postgres']);
});
