import { expect, test } from 'bun:test';

import { array } from './array.ts';
import { integer } from './number.ts';
import { object } from './object.ts';
import { refuse } from './schema.ts';

const ranks = array(integer().max(9)).min(1).max(2);

test('a list has a type and bounds', () => {
  expect([[1, 2], 'a', null, [], [1, 2, 3]].map((value) => ranks.check(value))).toEqual([
    { value: [1, 2] },
    refuse('must be an array'),
    refuse('must not be null'),
    refuse('must have at least 1 values'),
    refuse('must have at most 2 values'),
  ]);
});

test('each wrong value of a list is named by its index', () => {
  expect(ranks.check([10, 'a'])).toEqual({
    issues: [
      { path: '0', message: 'must be at most 9' },
      { path: '1', message: 'must be an integer' },
    ],
  });
});

test('a repeated key of a query string is a list', () => {
  expect(ranks.read(['1', 'a'])).toEqual([1, 'a']);
});

test('a list describes and shows its values', () => {
  expect(ranks.jsonSchema()).toEqual({
    type: 'array',
    minItems: 1,
    maxItems: 2,
    items: { type: 'integer', maximum: 9 },
  });
  expect(array(object({ id: integer() })).shape([{ id: 1, secret: 'x' } as { id: number }])).toEqual([{ id: 1 }]);
});
