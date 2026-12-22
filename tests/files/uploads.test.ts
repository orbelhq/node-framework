import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Uploads } from '../../src/files/uploads.ts';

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

test.each(['', '../notes', 'Notes', 'a/b'])('%j is no name of a folder', async (folder) => {
  await expect(uploads.store(new File([], 'a.txt'), folder)).rejects.toThrow('is no name of a folder');
});
