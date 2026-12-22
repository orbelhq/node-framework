import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { cacheCommands } from '../../src/console/cache.ts';

test('cache clear empties the cache of the API', async () => {
  const config = testConfig();
  const app = new App(config);
  const call = {
    root: '.',
    input: process.stdin,
    build: () => new App(config),
    options: {},
    words: [],
    print: () => undefined,
  };

  await app.cache.set('rates', [1]);

  expect(await cacheCommands[0]?.run(call)).toEqual({ value: { cleared: true }, text: 'Cache cleared.' });
  expect(await app.cache.get('rates')).toBeUndefined();
});
