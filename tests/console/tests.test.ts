import { expect, test } from 'bun:test';

import { testFiles } from '../../src/console/tests.ts';

test('the routes of a resource have a test of their own', () => {
  expect(Object.keys(testFiles)).toEqual(['tests/feature/{{path}}.test.ts']);
});
