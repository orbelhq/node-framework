import { expect, test } from 'bun:test';

import * as facade from '../../src/eslint/index.ts';

test('the module eslint exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['detour', 'limits', 'project', 'runtimeImports', 'runtimeModules']);
});
