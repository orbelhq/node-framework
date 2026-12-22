import { expect, test } from 'bun:test';

import * as facade from '../../src/routing/index.ts';

test('the module routing exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'PageOutput',
    'PageQuery',
    'Reply',
    'RouteBuilder',
    'RouteTree',
    'Router',
    'created',
    'outputSchema',
    'pageOf',
    'parsePath',
    'readParams',
    'successStatus',
  ]);
});
