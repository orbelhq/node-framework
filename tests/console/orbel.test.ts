import { expect, test } from 'bun:test';

import { ended } from '../../src/console/orbel.ts';

test('the process ends as its command did', () => {
  expect([process.exitCode, ended.code]).toEqual([1, 1]);
  expect(ended.output).toContain('at the root of the project');
  process.exitCode = 0;
});
