import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Page } from '../../src/data/index.ts';
import { Problem } from '../../src/problem/index.ts';
import {
  accepted,
  type AnyContext,
  created,
  pageOf,
  type Progress,
  Reply,
  type Route,
  versioned,
} from '../../src/routing/index.ts';
import { entityTag } from '../../src/http/etag.ts';
import { answerUnrouted, envelope, jsonResponse, problemResponse, ReplyWriter } from '../../src/http/reply.ts';

const User = z.object({ id: z.int() });
const show: Route = { method: 'GET', path: '/users/{id}', contract: { returns: User }, handle: String };

function contextWith(headers: Record<string, string> = {}, path = '/users/1'): AnyContext {
  const request = new Request(`http://localhost${path}`, { headers });

  return { request, url: new URL(request.url) } as AnyContext;
}

function toResponse(route: Route, context: AnyContext, answer: unknown): Response {
  const writer = new ReplyWriter(route, (_request, { pathname }) => (pathname === '/users/1' ? show : undefined));

  return writer.write(context, answer);
}

test('a value goes in data with its declared fields, a page with its position in meta', () => {
  const meta = { page: 1, per_page: 20, total: 1, last_page: 1 };

  expect(envelope(User, { id: 1, password: 'x' })).toBe('{"data":{"id":1}}');
  expect(JSON.parse(envelope(pageOf(User), new Page([{ id: 1 }], meta)))).toEqual({ data: [{ id: 1 }], meta });
});

test('an answer out of its schema breaks a rule, and another failure stays the same one', () => {
  const failed = new Error('no');
  const broken = {
    get id(): never {
      throw failed;
    },
  };

  expect(() => envelope(User, { id: 'x' })).toThrow('The answer does not follow the schema of its route');
  expect(() => envelope(User, broken)).toThrow(failed);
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

test('a 304 has the headers of the 200 that a cache keeps, and none of its body', () => {
  const kept = {
    'Cache-Control': 'public, max-age=60',
    'Content-Location': '/users/1',
    Expires: 'Wed, 23 Dec 2026 12:00:00 GMT',
    Vary: 'Accept-Language',
  };
  const answer = new Reply({ id: 1 }, { status: 200, headers: kept });
  const known = toResponse(show, contextWith({ 'If-None-Match': '*' }), answer);

  expect(known.status).toBe(304);
  expect([...known.headers]).toEqual([...new Headers({ ...kept, ETag: tagOfAda })]);
});

test('a tag that the handler gives stays alone, whatever its case', () => {
  const answer = new Reply({ id: 1 }, { status: 200, headers: { etag: 'W/"mine"' } });

  expect(toResponse(show, contextWith(), answer).headers.get('ETag')).toBe('W/"mine"');
  expect(toResponse(show, contextWith({ 'If-None-Match': 'W/"mine"' }), answer).status).toBe(304);
});

const tagOfAda = entityTag('{"data":{"id":1}}');

test.each([
  ['PUT', new Reply({ id: 1 }, { status: 200 }), tagOfAda],
  ['PATCH', { id: 1 }, tagOfAda],
  ['POST', created({ id: 1 }), tagOfAda],
  ['POST', created({ id: 2 }), null],
  ['POST', new Reply({ id: 1 }, { status: 201 }), null],
  ['POST', { id: 1 }, null],
  ['DELETE', { id: 1 }, null],
  ['PUT', new Reply({ id: 1 }, { status: 202 }), null],
] as const)('a %s that answers %j has the tag of the next GET, if one shows the same', (method, answer, tag) => {
  const path = method === 'POST' ? '/users' : '/users/1';
  const response = toResponse({ ...show, method }, contextWith({ 'If-None-Match': '*' }, path), answer);

  expect([response.status === 304, response.headers.get('ETag')]).toEqual([false, tag]);
});

test('a write that shows another value than the GET has no tag', () => {
  const contract = { returns: z.object({ id: z.int() }) };

  expect(toResponse({ ...show, method: 'PUT', contract }, contextWith(), { id: 1 }).headers.get('ETag')).toBeNull();
});

test('a creation is under the path of its request, or where the handler says', () => {
  const create: Route = { ...show, method: 'POST' };
  const locationOf = (answer: unknown): string | null =>
    toResponse(create, contextWith({}, '/orders/7/payments'), answer).headers.get('Location');

  expect(locationOf(created({ id: 9 }))).toBe('/orders/7/payments/9');
  expect(locationOf(created({ id: 9 }, { location: '/payments/9' }))).toBe('/payments/9');
  expect(toResponse(create, contextWith(), created({ id: 1 }, { location: '/users/1' })).headers.get('ETag')).toBe(
    tagOfAda,
  );
});

test.each(['https://other.example/users/1', 'http://[no'])('a creation at %s has no tag of this API', (location) => {
  const answer = toResponse({ ...show, method: 'POST' }, contextWith(), created({ id: 1 }, { location }));

  expect([answer.status, answer.headers.get('Location'), answer.headers.get('ETag')]).toEqual([201, location, null]);
});

test('the tag of a versioned value is its version', () => {
  const returns = versioned(User, ({ id }: z.infer<typeof User>) => `v${String(id)}`);
  const route: Route = { ...show, contract: { returns: returns as never } };

  expect(toResponse(route, contextWith(), { id: 4 }).headers.get('ETag')).toBe('"v4"');
  expect(toResponse(route, contextWith({ 'If-None-Match': '"v4"' }), { id: 4 }).status).toBe(304);
});

test.each([
  ['POST', { id: 4 }, '"v4"'],
  ['DELETE', { id: 4 }, null],
  ['PATCH', { id: 4 }, null],
  ['POST', created({ id: 4 }, { location: '/elsewhere' }), null],
  ['POST', new Reply({ id: 4 }, { status: 202 }), null],
] as const)(
  'without a GET of the same output, only an action has the version for tag: %s, %j',
  (method, answer, tag) => {
    const returns = versioned(User, ({ id }: z.infer<typeof User>) => `v${String(id)}`);
    const route: Route = { ...show, method, contract: { returns: returns as never } };

    expect(toResponse(route, contextWith({}, '/users/4/close'), answer).headers.get('ETag')).toBe(tag);
  },
);

test('a 401 always has a challenge', () => {
  const [plain, basic] = [{}, { 'www-authenticate': 'Basic' }].map((headers) =>
    problemResponse(new Problem(401, 'Sign in.', { headers })).headers.get('WWW-Authenticate'),
  );

  expect([plain, basic]).toEqual(['Bearer', 'Basic']);
});

test('a path tells the methods that it has', () => {
  const options = answerUnrouted('OPTIONS', ['GET', 'PUT']);

  expect([options.status, options.headers.get('Allow')]).toEqual([204, 'GET, HEAD, OPTIONS, PUT']);
  expect(() => answerUnrouted('PUT', ['POST'])).toThrow('The path does not answer PUT.');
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

test('work that goes on answers where to follow it, and when', () => {
  const route: Route = { method: 'POST', path: '/exports', contract: { returns: User, status: 202 }, handle: String };
  const answer = (progress?: Progress): Response =>
    toResponse(route, contextWith({}, '/exports'), accepted({ id: 1 }, progress));
  const followed = answer({ location: '/v1/exports/9', retryAfter: 1.2 });

  expect([followed.status, followed.headers.get('Location'), followed.headers.get('Retry-After')]).toEqual([
    202,
    '/v1/exports/9',
    '2',
  ]);
  expect([answer().status, answer().headers.has('Location'), answer().headers.has('Retry-After')]).toEqual([
    202,
    false,
    false,
  ]);
});

test('a problem names its request, unless it has an instance of its own', async () => {
  const own = new Problem(409, '', { instance: '/orders/7' });
  const documents = [problemResponse(new Problem(409), 'abc'), problemResponse(own, 'abc'), problemResponse(own)];

  expect(await Promise.all(documents.map((response) => response.json()))).toMatchObject([
    { instance: 'urn:orbel:request:abc' },
    { instance: '/orders/7' },
    { instance: '/orders/7' },
  ]);
  expect(await problemResponse(new Problem(409)).json()).not.toHaveProperty('instance');
});
