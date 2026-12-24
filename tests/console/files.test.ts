import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { writeSources } from '../../src/console/files.ts';

function newFolder(): string {
  return mkdtempSync(join(tmpdir(), 'orbel-'));
}

test('the files are written in their folders, and formatted', () => {
  const root = newFolder();

  symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
  writeSources(root, new Map([['src/deep/a.ts', 'const a   = 1']]));

  expect(readFileSync(join(root, 'src/deep/a.ts'), 'utf8')).toBe('const a = 1;\n');
});

test('the Prettier of the root formats the files of a project in a workspace', () => {
  const root = newFolder();
  const project = join(root, 'apps', 'api');

  symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
  mkdirSync(project, { recursive: true });
  writeSources(project, new Map([['a.ts', 'const a   = 1']]));

  expect(readFileSync(join(project, 'a.ts'), 'utf8')).toBe('const a = 1;\n');
});

test('without Prettier, the files stay and the error says what to run', () => {
  const root = newFolder();
  const write = (): void => {
    writeSources(root, new Map([['a.ts', 'const a   = 1']]));
  };

  expect(write).toThrow('npx prettier --write .');
  expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('const a   = 1');
});
