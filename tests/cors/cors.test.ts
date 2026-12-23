import { expect, test } from 'bun:test';

import type { Middleware } from '../../src/routing/index.ts';
import { cors } from '../../src/cors/cors.ts';

const site = 'https://app.example.com';

async function answer(middleware: Middleware, method: string, sent: Record<string, string>): Promise<Response> {
  const request = new Request('http://localhost/v1/users', { method });

  // A Request refuses the headers that only a browser sets, unless they are added to it.
  Object.entries(sent).forEach(([name, value]) => {
    request.headers.set(name, value);
  });

  const next = (): Promise<Response> => Promise.resolve(new Response('route', { status: 404 }));

  return middleware({ request, url: new URL(request.url), id: 'a', address: '' }, next);
}

function allowed({ headers }: Response): readonly (string | null)[] {
  return ['Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials', 'Vary'].map((name) => headers.get(name));
}

test('a listed origin may read every response, errors included', async () => {
  const response = await answer(cors({ origins: [site] }), 'GET', { Origin: site });

  expect([response.status, ...allowed(response)]).toEqual([404, site, null, 'Origin']);
  expect(response.headers.get('Access-Control-Expose-Headers')).toContain('ETag');
});

test('another origin gets no permission, and a cache keeps the answers apart', async () => {
  const other = await answer(cors({ origins: [site] }), 'GET', { Origin: 'https://evil.example' });

  expect(allowed(other)).toEqual([null, null, 'Origin']);
  expect(allowed(await answer(cors({ origins: [site] }), 'GET', {}))).toEqual([null, null, 'Origin']);
});

test('any origin is allowed with a star', async () => {
  expect(allowed(await answer(cors({ origins: ['*'] }), 'GET', { Origin: site }))).toEqual(['*', null, null]);
});

test('a preflight is answered without the route', async () => {
  const sent = { Origin: site, 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'x-a' };
  const response = await answer(cors({ origins: [site] }), 'OPTIONS', sent);

  expect([response.status, ...allowed(response)]).toEqual([
    204,
    site,
    null,
    'Access-Control-Request-Method, Access-Control-Request-Headers, Origin',
  ]);
  expect(response.headers.get('Access-Control-Allow-Methods')).toBe('PATCH');
  expect(response.headers.get('Access-Control-Allow-Headers')).toBe('x-a');
});

test('a preflight of another site, or without a header to allow, says nothing more', async () => {
  const sent = { Origin: site, 'Access-Control-Request-Method': 'GET' };
  const allowedOne = await answer(cors({ origins: [site] }), 'OPTIONS', sent);
  const refused = await answer(cors({ origins: [site] }), 'OPTIONS', { ...sent, Origin: 'https://evil.example' });

  expect(allowedOne.headers.get('Access-Control-Allow-Headers')).toBeNull();
  expect([refused.status, refused.headers.get('Access-Control-Allow-Methods')]).toEqual([404, null]);
});

test('an OPTIONS that is no preflight reaches the route', async () => {
  expect((await answer(cors({ origins: [site] }), 'OPTIONS', { Origin: site })).status).toBe(404);
});

test('credentials need named origins', async () => {
  const open = (): Middleware => cors({ origins: ['*'], credentials: true });
  const response = await answer(cors({ origins: [site], credentials: true }), 'GET', { Origin: site });

  expect(open).toThrow('name each origin that may send cookies');
  expect(allowed(response)).toEqual([site, 'true', 'Origin']);
});
