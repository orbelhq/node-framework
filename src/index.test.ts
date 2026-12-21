import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the package exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'App',
    'Cache',
    'Logger',
    'Problem',
    'Reply',
    'Router',
    'Sessions',
    'TrustedProxies',
    'compress',
    'cors',
    'createConfig',
    'created',
    'loadConfig',
    'pageOf',
    'run',
    'throttle',
  ]);
});
