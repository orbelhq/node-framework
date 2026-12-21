import { expect, test } from 'bun:test';

import { interfaceFiles } from './interface.ts';

test('the interface layer holds the routes and the response, each with its test', () => {
  expect(Object.keys(interfaceFiles).sort()).toEqual([
    'index.test.ts',
    'index.ts',
    'interface/response.test.ts',
    'interface/response.ts',
    'interface/routes.test.ts',
    'interface/routes.ts',
  ]);
});
