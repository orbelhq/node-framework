import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { cacheCommands } from '../../src/console/cache.ts';

const app = new App(testConfig());

function run(name: string): unknown {
  const call = {
    root: '.',
    source: import.meta.dirname,
    input: process.stdin,
    build: () => new App(app.config),
    options: {},
    words: [],
    print: () => undefined,
  };

  return cacheCommands.find((command) => command.name === name)?.run(call);
}

test('cache clear empties the cache of the API', async () => {
  await app.cache.set('rates', [1]);

  expect(await run('cache clear')).toEqual({ value: { cleared: true }, text: 'Cache cleared.' });
  expect(await app.cache.get('rates')).toBeUndefined();
});

test('cache prune keeps what has not expired', async () => {
  await app.cache.set('rates', [1], 60);

  expect(await run('cache prune')).toEqual({ value: { pruned: true }, text: 'Expired entries deleted.' });
  expect(await app.cache.get('rates')).toEqual([1]);
});
