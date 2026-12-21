import { expect, test } from 'bun:test';

import { moduleFiles } from './module.ts';

test('a module holds the model, the params and the service, each with its test', () => {
  expect(Object.keys(moduleFiles).sort()).toEqual([
    'params.test.ts',
    'params.ts',
    'service.test.ts',
    'service.ts',
    '{{file}}.test.ts',
    '{{file}}.ts',
  ]);
});
