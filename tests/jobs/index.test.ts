import { expect, test } from 'bun:test';

import * as facade from '../../src/jobs/index.ts';

test('the module jobs exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'JobBoard',
    'JobRegistry',
    'ScheduledRun',
    'job',
    'jobsTables',
    'schedule',
  ]);
});
