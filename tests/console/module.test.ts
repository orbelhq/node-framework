import { expect, test } from 'bun:test';

import { moduleFiles } from '../../src/console/module.ts';

test('a module holds its use cases, its model and its table, each with its test', () => {
  expect(Object.keys(moduleFiles).sort()).toEqual([
    'application/params.test.ts',
    'application/params.ts',
    'application/service.test.ts',
    'application/service.ts',
    'domain/{{file}}.test.ts',
    'domain/{{file}}.ts',
    'infrastructure/table.test.ts',
    'infrastructure/table.ts',
  ]);
});
