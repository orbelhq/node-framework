import { expect, test } from 'bun:test';

import { integer } from './number.ts';
import { object } from './object.ts';
import { refuse, refuseType } from './schema.ts';
import { string } from './text.ts';

test('a value of the wrong type is refused for its type, or because it is null', () => {
  expect(refuse('is required')).toEqual({ issues: [{ path: '', message: 'is required' }] });
  expect(refuseType(3, 'must be a string')).toEqual(refuse('must be a string'));
  expect(refuseType(null, 'must be a string')).toEqual(refuse('must not be null'));
});

test('a field is required unless its schema says otherwise', () => {
  expect(string().absent()).toEqual([refuse('is required')]);
  expect(string().optional().absent()).toEqual([]);
  expect(integer().default(20).absent()).toEqual([{ value: 20 }]);
});

test('an optional field is checked, read and described as the field itself', () => {
  const rank = integer().max(5).optional();

  expect(rank.optional()).toBe(rank);
  expect([rank.check(3), rank.check(9)]).toEqual([{ value: 3 }, refuse('must be at most 5')]);
  expect([rank.read(['3']), rank.jsonSchema()]).toEqual([3, { type: 'integer', maximum: 5 }]);
});

test('a default value is described', () => {
  expect(integer().default(20).jsonSchema()).toEqual({ type: 'integer', default: 20 });
});

test('a nullable value is null or the value itself', () => {
  const rank = integer().nullable();

  expect([rank.check(null), rank.check(3), rank.check('a')]).toEqual([
    { value: null },
    { value: 3 },
    refuse('must be an integer'),
  ]);
  expect([rank.read(['3']), rank.jsonSchema()]).toEqual([3, { anyOf: [{ type: 'integer' }, { type: 'null' }] }]);
});

test('a wrapped object still shows its declared fields only', () => {
  const author = object({ name: string() });
  const stored = { name: 'Ada', password: 'secret' };

  expect(author.optional().shape(stored)).toEqual({ name: 'Ada' });
  expect([author.nullable().shape(stored), author.nullable().shape(null)]).toEqual([{ name: 'Ada' }, null]);
});
