import { expect, test } from 'bun:test';

import { testConfig } from './config.ts';

test('each test has its own data and its own cache', () => {
  const [one, other] = [testConfig(), testConfig({ debug: true })];

  expect([one.databasePath, one.debug, other.debug]).toEqual([':memory:', false, true]);
  expect(one.cachePath).not.toBe(other.cachePath);
});
