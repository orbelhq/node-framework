import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { Database } from './database.ts';

interface Note {
  readonly text: string;
}

function newPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'orbel-')), 'storage', 'database.sqlite');
}

test('the rows survive the process, in a folder made for them', () => {
  const path = newPath();
  const written = new Database(path);

  written.table<Note>('notes').create({ text: 'kept' });
  written.close();

  const read = new Database(path);

  expect(read.table<Note>('notes', { unique: ['text'] }).find(1)).toEqual({ id: 1, text: 'kept' });
  read.close();
});

test('a transaction that fails undoes every change', () => {
  const database = new Database(':memory:');
  const notes = database.table<Note>('notes');
  const failing = (): void => {
    notes.create({ text: 'lost' });
    throw new Error('no');
  };
  const run = (): void => {
    database.transaction(failing);
  };

  expect(run).toThrow('no');
  expect(notes.count()).toBe(0);
});

test('a transaction inside another joins it', () => {
  const database = new Database(':memory:');
  const notes = database.table<Note>('notes');
  const id = database.transaction(() => notes.update(notes.create({ text: 'a' }).id, { text: 'b' }).id);

  expect(notes.find(id).text).toBe('b');
});

test('two connections of one file wait for each other instead of failing', () => {
  const path = newPath();
  const [one, two] = [new Database(path), new Database(path)];
  const [first, second] = [one.table<Note>('notes'), two.table<Note>('notes')];

  first.create({ text: 'a' });
  second.create({ text: 'b' });

  expect([first.count(), second.count()]).toEqual([2, 2]);
});
