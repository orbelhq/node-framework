import { expect, test } from 'bun:test';

import { testConfig } from '../../src/testing/config.ts';

test('each test has its own data, cache and uploads', () => {
  const [one, other] = [testConfig(), testConfig({ debug: true })];

  expect([one.debug, other.debug]).toEqual([false, true]);
  expect(one.storagePath).not.toBe(other.storagePath);
  expect(one.cachePath).not.toBe(other.cachePath);
  expect(one.uploadPath).not.toBe(other.uploadPath);
});
