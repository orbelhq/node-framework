import { expect, test } from 'bun:test';

import type { Method } from '../../src/routing/route.ts';
import { type Endpoint, readParams, RouteTree } from '../../src/routing/tree.ts';

const paths = ['/tags/{slug}', '/tags/me', '/tags/{slug}/posts', '/users/{id:int}', '/keys/{key:uuid}', '/a/b/c'];

function find(path: string): unknown {
  const tree = new RouteTree<string>();

  paths.forEach((declared) => {
    tree.add({ method: 'GET', path: declared }, declared);
  });

  const { endpoints, parts } = tree.match(path) ?? { endpoints: new Map<string, Endpoint<string>>(), parts: [] };

  return Array.from(endpoints.values(), (endpoint) => [endpoint.target, readParams(endpoint, parts)])[0];
}

test('a fixed segment wins over a parameter', () => {
  expect(['/tags/me', '/tags/42'].map(find)).toEqual([
    ['/tags/me', {}],
    ['/tags/{slug}', { slug: '42' }],
  ]);
});

test('a segment that leads nowhere gives way to the parameter', () => {
  expect(find('/tags/me/posts')).toEqual(['/tags/{slug}/posts', { slug: 'me' }]);
});

test('an integer is a number, and has one writing', () => {
  expect([find('/users/7'), find('/users/0')]).toEqual([
    ['/users/{id:int}', { id: 7 }],
    ['/users/{id:int}', { id: 0 }],
  ]);
});

test.each(['007', '-1', '1.5', 'x', '9007199254740993'])('%s is no integer of a path', (id) => {
  expect(find(`/users/${id}`)).toBeUndefined();
});

test('a UUID is a text of its form', () => {
  const key = '0b0e7c1e-52b1-4a50-9d0e-0c5d5c9f0a01';

  expect([find(`/keys/${key}`), find('/keys/none')]).toEqual([['/keys/{key:uuid}', { key }], undefined]);
});

test.each(['..%2Fetc', '%2E%2E', '.', 'a%5Cb', 'a%00'])(
  'the text %s would leave its segment, and matches nothing',
  (text) => {
    expect(find(`/tags/${text}`)).toBeUndefined();
  },
);

test('a text is decoded once the path is cut', () => {
  expect(find('/tags/a%25%20c')).toEqual(['/tags/{slug}', { slug: 'a% c' }]);
});

test.each(['/tags', '/tags/', '/tags//posts', '/a/b', '/a/b/c/d', '/tags/%E0%A4%A', '/'])('%s has no route', (path) => {
  expect(find(path)).toBeUndefined();
});

test('the methods of a path share its place, and a route is declared once', () => {
  const tree = new RouteTree<string>();
  const add = (method: Method, path: string) => (): void => {
    tree.add({ method, path }, method);
  };

  add('GET', '/users/{id:int}')();
  add('DELETE', '/users/{id:int}')();

  expect([...(tree.match('/users/1')?.endpoints.keys() ?? [])]).toEqual(['GET', 'DELETE']);
  expect(add('GET', '/users/{id:int}')).toThrow('GET /users/{id:int} is declared twice.');
  expect(add('GET', '/users/{user_id:int}/posts')).toThrow('user_id (int) is id (int) in another path');
  expect(add('GET', '/users/{id}/posts')).toThrow('id (text) is id (int) in another path');
});
