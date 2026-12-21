import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { Cache } from './cache.ts';

afterEach(() => {
  mock.restore();
});

/** Loads the numbers 1, 2, 3... so that a test sees which load a value comes from. */
function counter(): () => number {
  let loads = 0;

  return () => (loads += 1);
}

test('a value is loaded once, then again when its time is over', async () => {
  const clock = spyOn(performance, 'now').mockReturnValue(0);
  const cache = new Cache<number>({ seconds: 2 });
  const load = counter();
  const first = [await cache.remember('a', load), await cache.remember('b', load)];

  clock.mockReturnValue(1999);
  first.push(await cache.remember('a', load));
  clock.mockReturnValue(2000);
  expect([...first, await cache.remember('a', load)]).toEqual([1, 2, 1, 3]);
});

test('callers at the same time share one load', async () => {
  const cache = new Cache<number>({ seconds: 60 });
  const load = counter();

  expect(await Promise.all([cache.remember('a', load), cache.remember('a', load)])).toEqual([1, 1]);
});

test('a failed load reaches its callers, and the next one loads again', async () => {
  const cache = new Cache<number>({ seconds: 60 });

  const fail = (): never => {
    throw new Error('offline');
  };

  await expect(cache.remember('a', fail)).rejects.toThrow('offline');
  expect(await cache.remember('a', () => 1)).toBe(1);
});

test('an old load that fails leaves the newer value', async () => {
  const cache = new Cache<number>({ seconds: 60 });
  const { promise, reject } = Promise.withResolvers<number>();
  const old = cache.remember('a', () => promise);

  cache.forget('a');
  await cache.remember('a', () => 2);
  reject(new Error('late'));

  await expect(old).rejects.toThrow('late');
  expect(await cache.remember('a', () => 3)).toBe(2);
});

test('the least recently read value leaves first', async () => {
  const cache = new Cache<number>({ seconds: 60, entries: 2 });
  const load = counter();

  for (const key of ['a', 'b', 'a', 'c']) {
    await cache.remember(key, load);
  }

  expect([await cache.remember('a', load), await cache.remember('b', load)]).toEqual([1, 4]);
});

test('forget drops one key, and clear all of them', async () => {
  const cache = new Cache<number>({ seconds: 60 });
  const load = counter();

  await cache.remember('a', load);
  await cache.remember('b', load);
  cache.forget('a');
  expect([await cache.remember('a', load), await cache.remember('b', load)]).toEqual([3, 2]);
  cache.clear();
  expect(await cache.remember('b', load)).toBe(4);
});

test.each([{ seconds: 0 }, { seconds: 1.5 }, { seconds: 1, entries: 0 }])('%j is refused', (options) => {
  const create = (): Cache<number> => new Cache(options);

  expect(create).toThrow('whole numbers from 1');
});
