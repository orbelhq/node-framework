import { expect, test } from 'bun:test';

import { addDefaultHeaders, cacheHeaders, requestId, traceId, track } from '../../src/http/headers.ts';

function headersOf(path: string, response: Response, sent: Record<string, string> = {}): Headers {
  const request = new Request(`http://localhost${path}`, { headers: sent });

  addDefaultHeaders({ request, url: new URL(request.url), id: 'abc', address: '' }, response);

  return response.headers;
}

test.each(['0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904', '0B8F6A526C1E4F0E9D533F1C2A7BE904'])(
  'the id %s of the client is kept',
  (id) => {
    expect(requestId(id)).toBe(id);
  },
);

test.each([undefined, '', '0612345678', 'ada', 'a b', '0b8f6a526c1e4f0e9d533f1c2a7be904\n', '0'.repeat(33)])(
  'the id %p is replaced by a random UUID',
  (id) => {
    expect(requestId(id)).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    expect(requestId(id)).not.toBe(requestId(id));
  },
);

test('every response has the security headers and its id', () => {
  expect(Object.fromEntries(headersOf('/v1/users', new Response()))).toEqual({
    'cache-control': 'no-cache',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-request-id': 'abc',
  });
});

test('a header that the route set is kept', () => {
  const cookies: [string, string][] = [
    ['Cache-Control', 'max-age=60'],
    ['Set-Cookie', 'a=1'],
    ['Set-Cookie', 'b=2'],
  ];
  const headers = headersOf('/v1/users', new Response(null, { headers: cookies }));

  expect([headers.get('Cache-Control'), headers.getSetCookie()]).toEqual(['max-age=60', ['a=1', 'b=2']]);
});

test.each<[string, { init?: ResponseInit; sent?: Record<string, string> }, string]>([
  ['a signed-in client', { sent: { Authorization: 'Bearer a' } }, 'private, no-cache'],
  ['a browser with a session', { sent: { Cookie: '__Host-orbel_session=a' } }, 'private, no-cache'],
  ['a 401', { init: { status: 401 } }, 'no-store'],
  ['a cookie', { init: { headers: { 'Set-Cookie': 'a=1' } } }, 'no-store'],
])('the response of %s stays out of shared caches', (_case, { init, sent }, value) => {
  expect(headersOf('/v1/users', new Response(null, init), sent).get('Cache-Control')).toBe(value);
});

test('a path without version varies on the header that chooses it', () => {
  const vary = headersOf('/users', new Response(null, { headers: { Vary: 'Origin' } })).get('Vary');

  expect([vary, headersOf('/v1/users', new Response()).get('Vary')]).toEqual(['Origin, Accept-Version', null]);
});

const [trace, parent] = ['4bf92f3577b34da6a3ce929d0e0e4736', '00f067aa0ba902b7'];

test.each([
  [`00-${trace}-${parent}-01`, trace],
  [`01-${trace}-${parent}-01-more`, trace],
  [`00-${trace}-${parent}-01-more`, undefined],
  [`ff-${trace}-${parent}-01`, undefined],
  [`00-${'0'.repeat(32)}-${parent}-01`, undefined],
  [`00-${trace}-${'0'.repeat(16)}-01`, undefined],
  [`00-${trace.toUpperCase()}-${parent}-01`, undefined],
  ['text', undefined],
])('traceparent: %s names the trace %p', (traceparent, expected) => {
  expect(traceId(traceparent)).toBe(expected);
});

test('a request is tracked with its id, its trace and its method', () => {
  const id = '0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904';
  const headers = new Map([
    ['x-request-id', id],
    ['traceparent', `00-${trace}-${parent}-01`],
  ]);

  expect(track('POST', (name) => headers.get(name)).logged()).toMatchObject({ id, trace, method: 'POST' });
  expect(track('GET', () => undefined).trace).toBeNull();
});

test.each<
  [string, { status?: number; init?: Record<string, string>; sent?: Record<string, string> }, string | undefined]
>([
  ['a 200', {}, 'max-age=60'],
  ['a 304', { status: 304 }, 'max-age=60'],
  ['a signed-in client', { sent: { Authorization: 'Bearer a' } }, 'private, max-age=60'],
  ['a 404', { status: 404 }, undefined],
  ['a cookie', { init: { 'Set-Cookie': 'a=1' } }, undefined],
  ['a handler that says it', { init: { 'Cache-Control': 'no-store' } }, undefined],
])(
  'a route that is kept for a minute answers %s its own way',
  (_case, { status = 200, init = {}, sent = {} }, value) => {
    const request = new Request('http://localhost/v1/users', { headers: sent });
    const response = new Response(null, { status, headers: init });

    expect(cacheHeaders(request, response, 60)['Cache-Control']).toBe(value);
    expect(cacheHeaders(request, response, undefined)).toEqual({});
  },
);
