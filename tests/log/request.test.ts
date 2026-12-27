import { expect, test } from 'bun:test';

import { loggedRoute, TrackedRequest } from '../../src/log/request.ts';

test.each([
  ['/v1/orders/{id}', '/v1/orders/{id}'],
  ['/users/@me', '/users/me'],
  ['/', 'unmatched'],
  ['/v1/orders/42', 'unmatched'],
  ['/v1/0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904', 'unmatched'],
  [`/${'a'.repeat(499)}`, `/${'a'.repeat(499)}`],
  [`/${'a'.repeat(500)}`, 'unmatched'],
])('the template %p is written %p', (template, route) => {
  expect(loggedRoute(template)).toBe(route);
});

test('a request has no route until the router found one, and no status until its answer', () => {
  const request = new TrackedRequest({ id: 'a', method: 'GET' });

  expect(request.logged()).toEqual({ id: 'a', trace: null, method: 'GET', route: 'unmatched' });
  request.matched('/v1/orders/{id}');
  expect(request.logged(200)).toEqual({
    ...{ id: 'a', trace: null, method: 'GET', route: '/v1/orders/{id}' },
    answer: { status: 200, milliseconds: expect.any(Number) as number },
  });
});

test('a method that a client made up is not written', () => {
  expect(new TrackedRequest({ id: 'a', trace: 'b', method: 'ADA' }).logged()).toMatchObject({
    trace: 'b',
    method: 'OTHER',
  });
});
