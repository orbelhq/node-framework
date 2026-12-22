import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Cache } from '../../src/cache/cache.ts';

const folders: string[] = [];

afterEach(() => {
  setSystemTime();
  folders.splice(0).forEach((folder) => {
    rmSync(folder, { recursive: true });
  });
});

function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-cache-'));

  folders.push(folder);

  return folder;
}

/** Loads the numbers 1, 2, 3... so that a test sees which load a value comes from. */
function counter(): () => number {
  let loads = 0;

  return () => (loads += 1);
}

test('a value is kept for its time, for every process', async () => {
  const folder = newFolder();

  setSystemTime(1_000_000);
  await new Cache(folder).set('../any key', { id: 7 }, 2);
  setSystemTime(1_001_999);
  expect(await new Cache(folder).get('../any key')).toEqual({ id: 7 });
  setSystemTime(1_002_000);
  expect(await new Cache(folder).get('../any key')).toBeUndefined();
});

test('a value without a time stays until it is removed', async () => {
  const cache = new Cache(newFolder());

  await cache.set('a', 1);
  setSystemTime(Date.now() + 1e12);
  expect([await cache.get('a'), await cache.get('b')]).toEqual([1, undefined]);
  await cache.delete('a');
  await cache.delete('a');
  expect(await cache.get('a')).toBeUndefined();
});

test('a value is loaded once, then again when its time is over', async () => {
  const cache = new Cache(newFolder());
  const load = counter();
  const read = [await cache.remember('a', 60, load), await cache.remember('a', 60, load)];

  setSystemTime(Date.now() + 60_000);
  expect([...read, await cache.remember('a', 60, load)]).toEqual([1, 1, 2]);
});

test('calls at the same time share one load', async () => {
  const cache = new Cache(newFolder());
  const load = counter();

  expect(await Promise.all([cache.remember('a', 60, load), cache.remember('a', 60, load)])).toEqual([1, 1]);
});

test('a failed load reaches its callers, and the next one loads again', async () => {
  const cache = new Cache(newFolder());

  const fail = (): never => {
    throw new Error('offline');
  };

  await expect(cache.remember('a', 60, fail)).rejects.toThrow('offline');
  expect(await cache.remember('a', 60, () => 1)).toBe(1);
});

test('a key removed during its load is loaded again, and the old value is not kept', async () => {
  const cache = new Cache(newFolder());
  const { promise, resolve } = Promise.withResolvers<string>();
  const old = cache.remember('a', 60, () => promise);

  await cache.delete('a');

  const recent = cache.remember('a', 60, () => 'new');

  resolve('old');
  expect([await old, await recent, await cache.get('a')]).toEqual(['old', 'new', 'new']);
});

async function damage(cache: Cache, folder: string): Promise<void> {
  await cache.set('damaged', 1);
  writeFileSync(join(folder, String(readdirSync(folder)[0])), '{"value":');
  expect(await cache.get('damaged')).toBeUndefined();
}

test('a damaged file is a missing value, and pruning removes it with the values out of time', async () => {
  const folder = newFolder();
  const cache = new Cache(folder);

  await damage(cache, folder);
  await cache.set('old', 1, 1);
  setSystemTime(Date.now() + 1000);
  await cache.set('live', 1, 1);
  await cache.prune();
  expect([readdirSync(folder).length, await cache.get('live')]).toEqual([1, 1]);
});

test('clear removes every key, and no other file', async () => {
  const folder = newFolder();
  const cache = new Cache(folder);

  writeFileSync(join(folder, 'package.json'), '{}');
  await cache.set('a', 1);
  await cache.set('b', 1, 60);
  await cache.clear();
  expect(readdirSync(folder)).toEqual(['package.json']);
});

test.each([0, 1.5, Infinity])('%p seconds are refused', async (seconds) => {
  await expect(new Cache(newFolder()).set('a', 1, seconds)).rejects.toThrow('a whole number from 1');
});
