import { expect, test } from 'bun:test';

import { applicationFiles } from './application.ts';

test('the application layer holds the model and the service, each with its test', () => {
  expect(Object.keys(applicationFiles).sort()).toEqual([
    'application/service.test.ts',
    'application/service.ts',
    'application/{{file}}.test.ts',
    'application/{{file}}.ts',
  ]);
});
