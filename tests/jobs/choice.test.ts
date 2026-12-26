import { expect, test } from 'bun:test';

import { Choice } from '../../src/jobs/choice.ts';

test('each loss doubles the choice, 32 at most, and each job taken removes one', () => {
  const choice = new Choice();
  const widths = [choice.width];

  for (let losses = 0; losses < 6; losses += 1) {
    choice.lost();
    widths.push(choice.width);
  }

  choice.won();
  expect([...widths, choice.width]).toEqual([1, 2, 4, 8, 16, 32, 32, 31]);
});

test('a worker alone keeps the first job', () => {
  const choice = new Choice();

  choice.won();
  expect(choice.width).toBe(1);
  expect(choice.among(['first'])).toBe('first');
});

test('each of the jobs may be the one, and none is none', () => {
  const choice = new Choice();
  const chosen = new Set(Array.from({ length: 200 }, () => choice.among(['a', 'b', 'c'])));

  expect([...chosen].sort()).toEqual(['a', 'b', 'c']);
  expect(choice.among<string>([])).toBeUndefined();
});
