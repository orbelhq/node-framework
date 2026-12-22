import { expect, test } from 'bun:test';

import * as facade from '../../src/openapi/index.ts';

test('the module openapi exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['bodyOf', 'openApiDocument', 'parametersOf']);
});
