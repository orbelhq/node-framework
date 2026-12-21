import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the module schema exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'Schema',
    'array',
    'boolean',
    'file',
    'form',
    'integer',
    'isForm',
    'messagesByField',
    'number',
    'object',
    'oneOf',
    'string',
  ]);
});
