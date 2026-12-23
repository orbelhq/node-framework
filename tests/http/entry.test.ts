import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { entryPointsOf } from '../../src/http/entry.ts';
import { testConfig } from '../../src/testing/index.ts';

test('an API always has its probes, and shows its documents in debug only', () => {
  const pathsWith = (debug: boolean): string[] => [...entryPointsOf(new App(testConfig({ debug }))).keys()];

  expect(pathsWith(false)).toEqual(['/health', '/ready']);
  expect(pathsWith(true)).toEqual(['/health', '/ready', '/openapi.json', '/docs/client.js', '/docs']);
});
