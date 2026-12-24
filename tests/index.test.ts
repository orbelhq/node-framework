import { expect, test } from 'bun:test';

import * as facade from '../src/index.ts';

const names = [
  'App',
  'Cache',
  'DatabaseCounter',
  'DatabaseSessions',
  'Logger',
  'PreconditionFailed',
  'PreconditionRequired',
  'Problem',
  'Reply',
  'Sessions',
  'TrustedProxies',
  'accepted',
  'cors',
  'createConfig',
  'created',
  'loadConfig',
  'pageOf',
  'route',
  'run',
  'throttle',
  'versioned',
];

test('the package exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(names);
});
