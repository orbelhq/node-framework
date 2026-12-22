import { expect, test } from 'bun:test';

import { TrustedProxies } from '../../src/config/proxies.ts';

const proxies = new TrustedProxies(['10.0.0.0/8', '192.168.1.10', '2001:db8::/32', '::1']);

test.each([
  ['a direct client', '203.0.113.7', null, '203.0.113.7'],
  ['a client that forges the header', '203.0.113.7', '1.1.1.1', '203.0.113.7'],
  ['a client behind a proxy', '10.0.0.1', '203.0.113.7', '203.0.113.7'],
  [
    'a client behind two proxies, which forged a first hop',
    '10.0.0.1',
    '1.1.1.1, 203.0.113.7, 192.168.1.10',
    '203.0.113.7',
  ],
  ['a client behind an IPv6 proxy', '2001:db8::5', '2001:470::1', '2001:470::1'],
  ['a proxy seen as a mapped address', '::ffff:10.0.0.1', '203.0.113.7', '203.0.113.7'],
  ['a trusted client', '::1', '10.0.0.2', '10.0.0.2'],
  ['a hop that is no address', '10.0.0.1', '203.0.113.7, unknown', '10.0.0.1'],
  ['a peer without an address', '', null, ''],
])('the address of %s', (_case, peer, forwardedFor, client) => {
  expect(proxies.clientAddress(peer, forwardedFor)).toBe(client);
});

test.each(['proxy.example.com', '10.0.0.0/33', '10.0.0.0/', '10.0.0.0/a'])('%s is no network', (network) => {
  const read = (): TrustedProxies => new TrustedProxies([network]);

  expect(read).toThrow(`TRUSTED_PROXIES must list IP addresses or networks, not "${network}".`);
});
