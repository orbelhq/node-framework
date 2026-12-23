import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Uploads } from '../../src/filesystem/uploads.ts';

const root = mkdtempSync(join(tmpdir(), 'orbel-uploads-'));
const uploads = new Uploads(join(root, 'uploads'));

afterAll(() => {
  rmSync(root, { recursive: true });
});

test('a file is kept whole under a random name, for this user only', async () => {
  const bytes = Buffer.from('\x89PNG\r\n\x1a\n\x00\xff', 'latin1');
  const path = await uploads.store(new File([bytes], '../../me.php'), 'user_photos');

  expect(path).toMatch(/^uploads\/user_photos\/[\da-f-]{36}\.png$/);
  expect(readFileSync(join(root, path))).toEqual(bytes);
  expect(statSync(join(root, path)).mode & 0o777).toBe(0o600);
});

test.each([
  ['notes.TXT', '.txt'],
  ['archive.tar.gz', '.gz'],
  ['page.html', ''],
  ['logo.svg', ''],
  ['shell.php', ''],
  ['notes', ''],
])('a file named %s keeps the extension %j', async (name, extension) => {
  const path = await uploads.store(new File(['text'], name), 'notes');

  expect(path.slice(path.lastIndexOf('/') + 37)).toBe(extension);
});

test('a stored file is found by its path, and deleted once', async () => {
  const path = await uploads.store(new File(['text'], 'notes.txt'), 'user_notes');
  const bare = await uploads.store(new File(['text'], 'notes'), 'notes');

  expect([uploads.locate(path), uploads.locate(bare)]).toEqual([join(root, path), join(root, bare)]);
  expect(readFileSync(String(uploads.locate(path)), 'utf8')).toBe('text');
  expect([await uploads.delete(path), await uploads.delete(path), await uploads.delete(bare)]).toEqual([
    true,
    false,
    true,
  ]);
});

test.each([
  ...['', 'notes/a.txt', 'uploads/a.txt', 'uploads/notes/', 'uploads//a.txt', 'uploads/notes/..', 'uploads/../a.txt'],
  ...['uploads/notes/../../a.txt', 'uploads/notes/a/b.txt', 'uploads/notes/.env', '/uploads/notes/a.txt'],
  ...['uploads/notes/a.txt\n', 'uploads/notes/a.txt\0', 'uploads/notes/a\\b.txt', 'uploads/notes/a.tar.gz'],
])('%j is the path of no stored file', async (path) => {
  expect([uploads.locate(path), await uploads.delete(path)]).toEqual([undefined, false]);
});

test.each(['', '../notes', 'Notes', 'a/b'])('%j is no name of a folder', async (folder) => {
  await expect(uploads.store(new File([], 'a.txt'), folder)).rejects.toThrow('is no name of a folder');
});
