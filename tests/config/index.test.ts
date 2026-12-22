import { expect, test } from 'bun:test';

import * as facade from '../../src/config/index.ts';

test('the module config exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['Logger', 'TrustedProxies', 'createConfig', 'loadConfig']);
});
