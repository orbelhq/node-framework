import { expect, test } from 'bun:test';

import { interfaceFiles } from './interface.ts';

test('the interface layer holds the controller and the response, each with its test', () => {
  expect(Object.keys(interfaceFiles).sort()).toEqual([
    'index.test.ts',
    'index.ts',
    'interface/controller.test.ts',
    'interface/controller.ts',
    'interface/response.test.ts',
    'interface/response.ts',
  ]);
});
