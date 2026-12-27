import { expect, test } from 'bun:test';

import { hasVersion, Version, versionedPath, Versions } from '../../src/http/version.ts';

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

async function announcedBy(version: Version): Promise<unknown> {
  const { headers } = await version.announce(exchange, () => Promise.resolve(new Response()));

  return [headers.get('Deprecation'), headers.get('Sunset')];
}

test('a version announces its end once it is deprecated', async () => {
  const since = new Date('2026-12-21T00:00:00Z');
  const version = new Version();

  expect(await announcedBy(version)).toEqual([null, null]);
  version.deprecate({ since });
  expect(await announcedBy(version)).toEqual(['@1797811200', null]);
  version.deprecate({ since, sunset: new Date('2027-07-01T00:00:00Z') });
  expect(await announcedBy(version)).toEqual(['@1797811200', 'Thu, 01 Jul 2027 00:00:00 GMT']);
});

test('a version cannot stop before it is deprecated', () => {
  const [since, sunset] = [new Date('2026-12-21'), new Date('2026-12-20')];
  const deprecate = (): void => {
    new Version().deprecate({ since, sunset });
  };

  expect(deprecate).toThrow('sunset comes before since');
});

test('a version links to the page that explains its end, beside the links of the route', async () => {
  const [since, link] = [new Date('2026-12-21'), 'https://example.com/v2'];
  const version = new Version();
  const linkOf = async (): Promise<string | null> => {
    const response = new Response(null, { headers: { Link: '</a>; rel="next"' } });

    return (await version.announce(exchange, () => Promise.resolve(response))).headers.get('Link');
  };

  version.deprecate({ since, link });
  expect(await linkOf()).toBe('</a>; rel="next", <https://example.com/v2>; rel="deprecation"');
  version.deprecate({ since, sunset: new Date('2027-07-01'), link });
  expect(await linkOf()).toBe('</a>; rel="next", <https://example.com/v2>; rel="deprecation sunset"');
});

test.each(['example.com', 'https://a b', 'https://a>'])('%s is no link', (link) => {
  expect(() => {
    new Version().deprecate({ since: new Date(), link });
  }).toThrow('is not a link: write it https://...');
});

test('the versions are open one after the other, and each announces its own end', async () => {
  const versions = new Versions();

  versions.openTo(2);
  versions.deprecate(1, { since: new Date(0) });

  expect(
    await Promise.all(versions.opened.map(async ([number, version]) => [number, await announcedBy(version)])),
  ).toEqual([
    [1, ['@0', null]],
    [2, [null, null]],
  ]);
});

test.each([0, -1, 1.5, Number.NaN])('the version %p is never open', (number) => {
  expect(() => {
    new Versions().openTo(number);
  }).toThrow('is not a whole number from 1');
});
