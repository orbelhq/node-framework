import { expect, test } from 'bun:test';

import * as facade from '../src/index.ts';

test('the package exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'App',
    'Cache',
    'DatabaseSessions',
    'Logger',
    'Problem',
    'Reply',
    'Sessions',
    'TrustedProxies',
    'cors',
    'createConfig',
    'created',
    'loadConfig',
    'pageOf',
    'route',
    'run',
    'throttle',
  ]);
});
