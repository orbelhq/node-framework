import { expect, test } from 'bun:test';

import * as facade from '../../src/validation/index.ts';

test('the module validation exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'FieldsReader',
    'check',
    'checkInput',
    'hasFile',
    'isObject',
    'jsonSchemaOf',
    'messageOf',
    'messagesByField',
    'objectSchemaOf',
  ]);
});
