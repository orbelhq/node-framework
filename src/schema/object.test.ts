import { expect, test } from 'bun:test';

import { array } from './array.ts';
import { integer } from './number.ts';
import { object } from './object.ts';
import type { Infer } from './schema.ts';
import { refuse } from './schema.ts';
import { string } from './text.ts';

const User = object({
  id: integer(),
  name: string().max(5),
  bio: string().nullable().optional(),
  tags: array(string()).default([]),
});

type User = Infer<typeof User>;

test('a valid object keeps its declared fields only, with their defaults', () => {
  const ada: User = { id: 1, name: 'Ada', tags: [] };

  expect(User.check({ id: 1, name: 'Ada', admin: true })).toEqual({ value: ada });
  expect(User.check({ id: 1, name: 'Ada', bio: null, tags: ['a'] })).toEqual({
    value: { ...ada, bio: null, tags: ['a'] },
  });
});

test('every wrong field is named at once', () => {
  expect(User.check({ name: 'Ada Lovelace', tags: ['a', ''] })).toEqual({
    issues: [
      { path: 'id', message: 'is required' },
      { path: 'name', message: 'must be at most 5 characters' },
      { path: 'tags.1', message: 'is required' },
    ],
  });
});

test('a value that is no object is refused whole', () => {
  expect([null, [], 'a'].map((value) => User.check(value))).toEqual([
    refuse('must not be null'),
    refuse('must be an object'),
    refuse('must be an object'),
  ]);
});

test('a partial object may miss any field, but checks those sent', () => {
  expect([User.partial().check({}), User.partial().check({ name: '' })]).toEqual([
    { value: {} },
    { issues: [{ path: 'name', message: 'is required' }] },
  ]);
  expect(User.partial().jsonSchema()).not.toHaveProperty('required');
});

test('the fields of a query string are read by their type, and the missing ones left out', () => {
  const query = new URLSearchParams('id=2&tags=a&tags=b&admin=1');

  expect(User.readFields((name) => query.getAll(name))).toEqual({ id: 2, tags: ['a', 'b'] });
});

test('a response shows the declared fields only, in their order', () => {
  const stored = { password: 'secret', tags: [], name: 'Ada', id: 1 };

  expect(JSON.stringify(User.shape(stored))).toBe('{"id":1,"name":"Ada","tags":[]}');
});

test('an object describes its fields and those that are required', () => {
  expect(object({ id: integer(), rank: integer().optional() }).jsonSchema()).toEqual({
    type: 'object',
    properties: { id: { type: 'integer' }, rank: { type: 'integer' } },
    required: ['id'],
  });
});
