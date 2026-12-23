import { expect, test } from 'bun:test';

import { parsePath, type PathParams, pathSchemas, publicPath } from '../../src/routing/path.ts';

const path = '/users/{user_id:int}/keys/{key:uuid}/{slug}';

test('a path is cut in fixed texts and parameters, each with its type', () => {
  expect(parsePath(path)).toEqual([
    { kind: 'fixed', text: 'users' },
    { kind: 'int', text: 'user_id' },
    { kind: 'fixed', text: 'keys' },
    { kind: 'uuid', text: 'key' },
    { kind: 'text', text: 'slug' },
  ]);
});

test('the type of a path gives the type of its parameters', () => {
  const params: PathParams<typeof path> = { user_id: 1, key: 'a', slug: 'b' };

  expect(Object.keys(params)).toEqual(['user_id', 'key', 'slug']);
});

test('a client reads the path without its types, and their schemas apart', () => {
  expect(publicPath(path)).toBe('/users/{user_id}/keys/{key}/{slug}');
  expect(pathSchemas(path)).toEqual({
    user_id: { type: 'integer', minimum: 0 },
    key: { type: 'string', format: 'uuid' },
    slug: { type: 'string' },
  });
});

test.each(['users', '/users/', '/users/{id', '/users/a{id}', '/users/{id:float}', '//users', '/'])(
  '%s is not written as a path',
  (written) => {
    const parse = (): unknown => parsePath(written);

    expect(parse).toThrow('is not written as /users/{id:int}');
  },
);

test('a parameter has one place', () => {
  const parse = (): unknown => parsePath('/users/{id:int}/posts/{id:int}');

  expect(parse).toThrow('names a parameter twice');
});
