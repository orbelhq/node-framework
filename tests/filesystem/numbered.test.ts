import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { NumberedFiles } from '../../src/filesystem/numbered.ts';

const notes = new NumberedFiles({ extension: '.md', one: 'a note', example: 'first_steps' });

test('the files of a folder come in the order of their names', () => {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  for (const name of ['0010_last.md', '0002_first.md', 'other.txt']) {
    writeFileSync(join(folder, name), '');
  }

  expect(notes.namesIn(folder)).toEqual(['0002_first.md', '0010_last.md']);
  expect(notes.next(folder, 'more')).toBe('0011_more.md');
});

test('the first file makes its folder', () => {
  const folder = join(mkdtempSync(join(tmpdir(), 'orbel-')), 'notes');

  expect(notes.namesIn(folder)).toEqual([]);
  expect(notes.write(folder, 'first_steps', 'Start.')).toBe('0001_first_steps.md');
  expect(readFileSync(join(folder, '0001_first_steps.md'), 'utf8')).toBe('Start.');
});

test.each(['', 'First', '../first', 'first__steps', '1st'])('%p names no file', (name) => {
  expect(() => notes.next('missing', name)).toThrow(`"${name}" is no name of a note: write it as first_steps.`);
});
