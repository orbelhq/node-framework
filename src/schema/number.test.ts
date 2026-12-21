import { expect, test } from 'bun:test';

import { integer, number } from './number.ts';
import { refuse } from './schema.ts';

test('a number is finite', () => {
  expect([1.5, Number.NaN, Infinity, '1'].map((value) => number().check(value))).toEqual([
    { value: 1.5 },
    refuse('must be a number'),
    refuse('must be a number'),
    refuse('must be a number'),
  ]);
});

test('an integer is whole and exact', () => {
  expect([3, 1.5, 2 ** 53].map((value) => integer().check(value))).toEqual([
    { value: 3 },
    refuse('must be an integer'),
    refuse('must be an integer'),
  ]);
});

test('the bounds are included', () => {
  expect([1, 5, 0, 6].map((value) => integer().min(1).max(5).check(value))).toEqual([
    { value: 1 },
    { value: 5 },
    refuse('must be at least 1'),
    refuse('must be at most 5'),
  ]);
});

test('an integer with a bound is still an integer', () => {
  expect(integer().min(1).check(1.5)).toEqual(refuse('must be an integer'));
  expect(number().min(1).max(5).jsonSchema()).toEqual({ type: 'number', minimum: 1, maximum: 5 });
  expect(integer().jsonSchema()).toEqual({ type: 'integer' });
});

test('a text of a query string is read as a decimal number only', () => {
  expect([['-1.5'], ['12'], ['0x10'], ['1e3'], [' 1'], [''], []].map((texts) => number().read(texts))).toEqual([
    -1.5,
    12,
    '0x10',
    '1e3',
    ' 1',
    '',
    '',
  ]);
});
