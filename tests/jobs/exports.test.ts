import { expect, test } from 'bun:test';

import * as facade from '../../src/jobs/exports.ts';

test('@orbel/framework/jobs exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['ScheduledRun', 'job', 'schedule']);
});
