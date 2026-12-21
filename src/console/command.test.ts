import { expect, test } from 'bun:test';

import { changed, table } from './command.ts';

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
