import { expect, test } from 'bun:test';

import type { JsonSchema } from '../../src/validation/index.ts';
import { codeOf, lengthOf, numbersNear, numbersOf, samplesOf, textOf, twoOf } from '../../src/console/samples.ts';

test('a text is always written as a text', () => {
  expect(['a', "it's", '`${process.exit()}`', '\\', 2].map(codeOf)).toEqual([
    "'a'",
    `"it's"`,
    "'`${process.exit()}`'",
    '"\\\\"',
    '2',
  ]);
});

test('only the keywords with a number count', () => {
  expect(numbersOf({ minimum: 1, maximum: 'a' }, ['minimum', 'maximum', 'multipleOf'])).toEqual([1]);
});

test.each<[JsonSchema, readonly [string, string]]>([
  [{ type: 'integer' }, ['1', '2']],
  [{ type: 'number' }, ['1.5', '2.5']],
  [{ type: 'integer', minimum: 100, multipleOf: 5 }, ['100', '100']],
  [{ type: 'number', exclusiveMinimum: 0, maximum: 0.5 }, ['0.5', '0.25']],
  [{ type: 'integer', minimum: 10, maximum: 10 }, ['10', '10']],
])('the numbers of %j are valid', (schema, samples) => {
  expect(samplesOf(schema, numbersNear(schema))).toEqual(samples);
});

test('bounds that no value fits are refused', () => {
  const schema: JsonSchema = { type: 'integer', minimum: 2, maximum: 1 };

  expect(() => samplesOf(schema, numbersNear(schema))).toThrow('no example value fits its schema');
});

test('one value alone is given twice', () => {
  expect(twoOf(['a'])).toEqual(["'a'", "'a'"]);
});

test('a text is as long as it must be, and stays short in the code', () => {
  expect([{}, { minLength: 30 }, { maxLength: 2 }].map(lengthOf)).toEqual([3, 30, 2]);
  expect([textOf('a', 3), textOf('a', 30)]).toEqual(["'aaa'", "'a'.repeat(30)"]);
});
