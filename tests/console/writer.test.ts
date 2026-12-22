import { expect, test } from 'bun:test';

import { writerFor } from '../../src/console/writer.ts';

function written(words: readonly string[]): readonly string[] {
  const lines: string[] = [];
  const writer = writerFor(words, {
    print: (text) => lines.push(`out ${text}`),
    printError: (text) => lines.push(`error ${text}`),
  });

  writer.progress('step');
  writer.result({ value: { passed: true }, text: 'Passed' });
  writer.result({ value: null, text: '' });
  writer.error('wrong');

  return lines;
}

test('a person reads a text, and the errors apart', () => {
  expect(written(['check'])).toEqual(['out step', 'out Passed', 'error wrong']);
});

test('a program reads JSON on the standard output only', () => {
  expect(written(['check', '--json'])).toEqual(['out {"passed":true}', 'out null', 'out {"error":"wrong"}']);
});
