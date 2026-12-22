import { expect, test } from 'bun:test';

import { announce, hasVersion, versionedPath } from '../../src/http/version.ts';

const request = new Request('http://localhost/v1/users');
const exchange = { request, url: new URL(request.url), id: 'a', address: '' };

test('a path names its version by its prefix only', () => {
  expect(['/v1', '/v12/users', '/venues', '/v1x', '/users/v1'].map(hasVersion)).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

test.each([
  ['/users', '2', '/v2/users'],
  ['/users/', 'v2', '/v2/users'],
  ['/v1/users', '2', '/v1/users'],
  ['/users', '+2', '/users'],
  ['/users', '', '/users'],
])('%s with Accept-Version: %s is %s', (path, version, versioned) => {
  const asked = new Request(`http://localhost${path}`, { headers: { 'Accept-Version': version } });

  expect(versionedPath(asked, new URL(asked.url))).toBe(versioned);
});

test('a path without the header stays as it is', () => {
  expect(versionedPath(request, exchange.url)).toBe('/v1/users');
});

test('a deprecated version announces its end', async () => {
  const since = new Date('2026-12-21T00:00:00Z');
  const next = (): Promise<Response> => Promise.resolve(new Response());
  const { headers } = await announce({ since, sunset: new Date('2027-07-01T00:00:00Z') })(exchange, next);
  const open = await announce({ since })(exchange, next);

  expect([headers.get('Deprecation'), headers.get('Sunset')]).toEqual(['@1797811200', 'Thu, 01 Jul 2027 00:00:00 GMT']);
  expect([open.headers.has('Deprecation'), open.headers.has('Sunset')]).toEqual([true, false]);
});
