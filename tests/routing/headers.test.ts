import { expect, test } from 'bun:test';
import { z } from 'zod';

import type { Method, Route } from '../../src/routing/index.ts';
import { answeredHeaders, sentHeaders } from '../../src/routing/headers.ts';
import { versioned } from '../../src/routing/output.ts';

const returns = z.object({ id: z.int() });
const aggregate = versioned(returns, ({ id }: { id: number }) => id) as never;

function routeOf(method: Method, contract: Route['contract']): Route {
  return { method, path: '/users', contract, handle: String };
}

test('a route that checks If-Match reads it, and says when it must be sent', () => {
  expect(sentHeaders(routeOf('PUT', {}))).toEqual([]);
  expect(sentHeaders(routeOf('PUT', { precondition: 'optional' }))).toMatchObject([
    { name: 'If-Match', in: 'header', required: false },
  ]);
  expect(sentHeaders(routeOf('PUT', { precondition: 'required' }))).toMatchObject([{ required: true }]);
});

test('an idempotent route needs a key', () => {
  expect(sentHeaders(routeOf('POST', { idempotent: true }))).toMatchObject([
    { name: 'Idempotency-Key', in: 'header', required: true },
  ]);
});

test.each([
  ['a GET', routeOf('GET', { returns }), ['ETag']],
  ['a change', routeOf('PATCH', { returns }), ['ETag']],
  ['a creation', routeOf('POST', { returns, status: 201 }), ['ETag', 'Location']],
  ['an action', routeOf('POST', { returns }), []],
  ['an action on an aggregate', routeOf('POST', { returns: aggregate }), ['ETag']],
  ['a DELETE of an aggregate', routeOf('DELETE', { returns: aggregate }), []],
  ['a work on an aggregate', routeOf('POST', { returns: aggregate, status: 202 }), ['Location', 'Retry-After']],
  ['a work that goes on', routeOf('POST', { returns, status: 202 }), ['Location', 'Retry-After']],
  ['an idempotent action', routeOf('POST', { returns, idempotent: true }), ['Idempotent-Replayed']],
  ['a DELETE that shows what it removed', routeOf('DELETE', { returns }), []],
  ['a DELETE', routeOf('DELETE', {}), []],
  ['a route that describes one', routeOf('POST', { headers: { 'X-Cost': 'In cents.' } }), ['X-Cost']],
])('%s answers its headers', (_case, route, names) => {
  expect(Object.keys(answeredHeaders(route)['headers'] ?? {})).toEqual(names);
});

test('a header has its description', () => {
  expect(answeredHeaders(routeOf('POST', { headers: { 'X-Cost': 'In cents.' } }))).toEqual({
    headers: { 'X-Cost': { description: 'In cents.', schema: { type: 'string' } } },
  });
});
