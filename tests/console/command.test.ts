import { expect, spyOn, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { changed, onApi, table } from '../../src/console/command.ts';

test('a change lists its files, the created ones first, then what to do next', () => {
  expect(changed({ created: ['a.ts'], updated: ['b.ts'], next: 'Go on.' })).toEqual({
    value: { files: ['a.ts', 'b.ts'], next: 'Go on.' },
    text: 'Created: a.ts\nUpdated: b.ts\nGo on.',
  });
  expect(changed({ created: [], updated: ['b.ts'], next: '' }).text).toBe('Updated: b.ts');
});

test('the columns of a table are aligned, without spaces at the end', () => {
  expect(
    table([
      ['a', 'long name'],
      ['longer', 'b'],
    ]),
  ).toBe('a       long name\nlonger  b');
});

test('the API of a command is closed, even when the command fails', async () => {
  const app = new App(testConfig());
  const close = spyOn(app, 'close');
  const run = onApi(() => Promise.reject(new Error('no disk')));

  await expect(
    run({
      root: '.',
      source: import.meta.dirname,
      input: process.stdin,
      build: () => app,
      options: {},
      words: [],
      print: String,
    }),
  ).rejects.toThrow('no disk');
  expect(close).toHaveBeenCalledTimes(1);
});
