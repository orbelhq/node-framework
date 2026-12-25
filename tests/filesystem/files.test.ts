import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PrivateFiles } from '../../src/filesystem/files.ts';

const root = mkdtempSync(join(tmpdir(), 'orbel-files-'));

afterAll(() => {
  rmSync(root, { recursive: true });
});

test('a folder that does not exist has no file', async () => {
  const files = new PrivateFiles(join(root, 'missing'));

  await files.remove('a.json');
  expect([await files.names(), await files.read('a.json')]).toEqual([[], undefined]);
});

test('a file is written whole, for this user only', async () => {
  const folder = join(root, 'written', 'deep');
  const files = new PrivateFiles(folder);

  await files.write('a.json', 'old');
  await files.write('a.json', 'new');
  expect([await files.read('a.json'), await files.names()]).toEqual(['new', ['a.json']]);
  expect([statSync(folder).mode & 0o777, statSync(join(folder, 'a.json')).mode & 0o777]).toEqual([0o700, 0o600]);
  await files.remove('a.json');
  expect(await files.names()).toEqual([]);
});

test('of the calls that remove a file at once, one alone gets true', async () => {
  const files = new PrivateFiles(join(root, 'once'));

  // Many times, since the calls may follow each other by luck.
  for (let round = 0; round < 50; round += 1) {
    await files.write('a.json', 'text');
    const removals = await Promise.all(Array.from({ length: 12 }, () => files.remove('a.json')));

    expect(removals.filter(Boolean)).toHaveLength(1);
  }

  expect(await files.names()).toEqual([]);
});

test('a write that fails leaves no draft', async () => {
  const folder = join(root, 'taken');

  mkdirSync(join(folder, 'a.json'), { recursive: true });
  await expect(new PrivateFiles(folder).write('a.json', 'text')).rejects.toThrow();
  expect(readdirSync(folder)).toEqual(['a.json']);
});

test('a folder that is a file is an error', async () => {
  writeFileSync(join(root, 'file'), '');
  await expect(new PrivateFiles(join(root, 'file')).names()).rejects.toThrow('ENOTDIR');
});
