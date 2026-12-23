import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Page } from '../../src/store/index.ts';
import { Problem } from '../../src/problem/index.ts';
import { type AnyContext, pageOf, Reply, type Route } from '../../src/routing/index.ts';
import { entityTag } from '../../src/http/etag.ts';
import { envelope, jsonResponse, problemResponse, toResponse } from '../../src/http/reply.ts';

const User = z.object({ id: z.int() });
const show: Route = { method: 'GET', path: '/users/{id}', contract: { returns: User }, handle: String };

function contextWith(headers: Record<string, string> = {}): AnyContext {
  return { request: new Request('http://localhost/', { headers }) } as AnyContext;
}

test('a value goes in data with its declared fields, a page with its position in meta', () => {
  const meta = { page: 1, per_page: 20, total: 1, last_page: 1 };

  expect(envelope(User, { id: 1, password: 'x' })).toBe('{"data":{"id":1}}');
  expect(JSON.parse(envelope(pageOf(User), new Page([{ id: 1 }], meta)))).toEqual({ data: [{ id: 1 }], meta });
});

test('a JSON response tells its type and its length in bytes', () => {
  const { headers, status } = jsonResponse('{"a":"é"}', { status: 202, headers: { 'X-A': '1' } });

  expect([status, headers.get('Content-Type'), headers.get('Content-Length'), headers.get('X-A')]).toEqual([
    202,
    'application/json',
    '10',
    '1',
  ]);
});

test('a problem is answered with its status and its headers', () => {
  const response = problemResponse(new Problem(429, 'Slow.', { headers: { 'Retry-After': '9' } }));

  expect([response.status, response.headers.get('Content-Type'), response.headers.get('Retry-After')]).toEqual([
    429,
    'application/problem+json',
    '9',
  ]);
});

test('a GET answers the ETag of its body, then 304 to who sends it back', async () => {
  const tag = entityTag('{"data":{"id":1}}');
  const fresh = toResponse(show, contextWith(), { id: 1 });
  const known = toResponse(show, contextWith({ 'If-None-Match': `W/${tag}` }), { id: 1 });

  expect([fresh.status, fresh.headers.get('ETag')]).toEqual([200, tag]);
  expect([known.status, known.headers.get('ETag'), await known.text()]).toEqual([304, tag, '']);
});

test('a write has no ETag', () => {
  const response = toResponse({ ...show, method: 'POST' }, contextWith({ 'If-None-Match': '*' }), { id: 1 });

  expect([response.status, response.headers.get('ETag')]).toEqual([200, null]);
});

test('a route without a value answers 204, or the status of its reply', () => {
  const remove: Route = { ...show, method: 'DELETE', contract: {} };

  expect(toResponse(remove, contextWith(), undefined).status).toBe(204);
  expect(toResponse(remove, contextWith(), new Reply(undefined, { status: 202 })).status).toBe(202);
});

test('a Response is sent as it is, with headers that can still change', async () => {
  const response = toResponse(show, contextWith(), Response.redirect('http://localhost/other', 307));

  response.headers.set('X-Request-Id', 'a');
  expect([response.status, response.headers.get('Location')]).toEqual([307, 'http://localhost/other']);
  expect(await toResponse(show, contextWith(), new Response('csv')).text()).toBe('csv');
});
