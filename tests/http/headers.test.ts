import { expect, test } from 'bun:test';

import { addDefaultHeaders, requestId } from '../../src/http/headers.ts';

function headersOf(path: string, response: Response, sent: Record<string, string> = {}): Headers {
  const request = new Request(`http://localhost${path}`, { headers: sent });

  addDefaultHeaders({ request, url: new URL(request.url), id: 'abc', address: '' }, response);

  return response.headers;
}

test('the id of the client is kept when it is safe, or replaced', () => {
  const idOf = (id: string): string => requestId(new Headers({ 'X-Request-Id': id }));

  expect(idOf('order-3.a_b')).toBe('order-3.a_b');
  expect([idOf('a b'), idOf('a'.repeat(65)), requestId(new Headers())].map((id) => id.length)).toEqual([36, 36, 36]);
});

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
