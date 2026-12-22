import { expect, test } from 'bun:test';

import { Fake } from '../../src/store/fake.ts';

test('the values are plausible', () => {
  const fake = new Fake();

  expect(fake.name()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  expect(fake.email()).toMatch(/^[a-z]+\.\d{1,4}@example\.com$/);
  expect(fake.word()).toMatch(/^[a-z]+$/);
  expect(fake.sentence(3)).toMatch(/^[A-Z][a-z]+ [a-z]+ [a-z]+\.$/);
  expect(fake.date()).toMatch(/^2026-\d\d-\d\d$/);
});

test('the values are the same each time, and differ from one to the next', () => {
  const [first, second] = [new Fake(), new Fake()];
  const names = Array.from({ length: 20 }, () => first.name());

  expect(names[0]).toBe('Linus Kim');
  expect(Array.from({ length: 20 }, () => second.name())).toEqual(names);
  expect(new Set(names).size).toBeGreaterThan(10);
});

/** The values of a column, each one once. */
function distinct<T>(rows: readonly T[]): readonly T[] {
  return [...new Set(rows)].sort();
}

test('a number goes from the lowest to the highest, and a choice through every value', () => {
  const fake = new Fake();
  const hundred = Array.from({ length: 100 });

  expect(distinct(hundred.map(() => fake.number(1, 3)))).toEqual([1, 2, 3]);
  expect(distinct(hundred.map(() => fake.pick(['a', 'b'])))).toEqual(['a', 'b']);
  expect(distinct(hundred.map(() => fake.boolean()))).toEqual([false, true]);
});
