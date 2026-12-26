import { expect, test } from 'bun:test';

import * as facade from '../../src/testing/index.ts';

test('the module testing exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['answerOf', 'client', 'runJobs', 'testClient', 'testConfig']);
});
