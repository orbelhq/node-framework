import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the module postgres exports its driver only', () => {
  expect(Object.keys(facade)).toEqual(['postgres']);
});
