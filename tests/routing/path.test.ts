import { expect, test } from 'bun:test';

import { parsePath, type PathParams } from '../../src/routing/path.ts';

test('a path is cut in fixed texts, ids and other parameters', () => {
  expect(parsePath('/users/{user_id}/posts/{slug}')).toEqual([
    { kind: 'fixed', text: 'users' },
    { kind: 'integer', text: 'user_id' },
    { kind: 'fixed', text: 'posts' },
    { kind: 'text', text: 'slug' },
  ]);
});

test('the type of a path gives the type of its parameters', () => {
  const params: PathParams<'/users/{user_id}/posts/{slug}'> = { user_id: 1, slug: 'a' };

  expect(Object.keys(params)).toEqual(['user_id', 'slug']);
});

test.each(['users', '/users/', '/users/{id', '/users/a{id}', '//users', '/'])('%s is not written as a path', (path) => {
  const parse = (): unknown => parsePath(path);

  expect(parse).toThrow('is not written as /users/{id}.');
});

test('a parameter has one place', () => {
  const parse = (): unknown => parsePath('/users/{id}/posts/{id}');

  expect(parse).toThrow('names a parameter twice');
});
