import { expect, test } from 'bun:test';

import { type Endpoint, readParams, RouteTree } from '../../src/routing/tree.ts';

const paths = ['/tags/{slug}', '/tags/{id}', '/tags/me', '/tags/{slug}/posts', '/a/b/c'];

function find(path: string): unknown {
  const tree = new RouteTree<string>();

  paths.forEach((declared) => {
    tree.add({ method: 'GET', path: declared }, declared);
  });

  const { endpoints, parts } = tree.match(path) ?? { endpoints: new Map<string, Endpoint<string>>(), parts: [] };

  return Array.from(endpoints.values(), (endpoint) => [endpoint.target, readParams(endpoint, parts)])[0];
}

test('a fixed segment wins over an integer, and an integer over a text', () => {
  expect(['/tags/me', '/tags/42', '/tags/node'].map(find)).toEqual([
    ['/tags/me', {}],
    ['/tags/{id}', { id: 42 }],
    ['/tags/{slug}', { slug: 'node' }],
  ]);
});

test('a segment that leads nowhere gives way to the next one', () => {
  expect([find('/tags/me/posts'), find('/tags/42/posts')]).toEqual([
    ['/tags/{slug}/posts', { slug: 'me' }],
    ['/tags/{slug}/posts', { slug: '42' }],
  ]);
});

test('an integer that JavaScript cannot hold is a text, never another id', () => {
  expect(find('/tags/9007199254740993')).toEqual(['/tags/{slug}', { slug: '9007199254740993' }]);
});

test('a text is decoded once the path is cut', () => {
  expect(find('/tags/a%2Fb%20c')).toEqual(['/tags/{slug}', { slug: 'a/b c' }]);
});

test.each(['/tags', '/tags/', '/tags//posts', '/a/b', '/a/b/c/d', '/tags/%E0%A4%A', '/'])('%s has no route', (path) => {
  expect(find(path)).toBeUndefined();
});

test('the methods of a path share its place, and a route is declared once', () => {
  const tree = new RouteTree<string>();

  tree.add({ method: 'GET', path: '/users/{id}' }, 'show');
  tree.add({ method: 'DELETE', path: '/users/{user_id}' }, 'remove');

  const again = (): void => {
    tree.add({ method: 'GET', path: '/users/{other_id}' }, 'again');
  };

  expect([...(tree.match('/users/1')?.endpoints.keys() ?? [])]).toEqual(['GET', 'DELETE']);
  expect(again).toThrow('GET /users/{other_id} is declared twice.');
});
