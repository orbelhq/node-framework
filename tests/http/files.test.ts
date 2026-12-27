import { relative } from 'node:path';
import { expect, test } from 'bun:test';

import { exportsOf } from '../../src/http/files.ts';

test('a file is read from the folder of the process, and only once', async () => {
  const path = relative(process.cwd(), import.meta.filename);

  expect(await exportsOf('tests/http/sources.ts')).toHaveProperty('sourceWith');
  expect(await exportsOf('tests/http/sources.ts')).toBe(await exportsOf(path.replace('files.test.ts', 'sources.ts')));
});
