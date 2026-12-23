import { expect, test } from 'bun:test';

import { TrustedProxies } from '../../src/config/proxies.ts';

const proxies = new TrustedProxies(['10.0.0.0/8', '192.168.1.10', '2001:db8::/32', '::1']);

test.each([
  ['a direct client', { peer: '203.0.113.7', forwardedFor: null }, '203.0.113.7'],
  ['a client that forges the header', { peer: '203.0.113.7', forwardedFor: '1.1.1.1' }, '203.0.113.7'],
  ['a client behind a proxy', { peer: '10.0.0.1', forwardedFor: '203.0.113.7' }, '203.0.113.7'],
  [
    'a client behind two proxies, which forged a first hop',
    { peer: '10.0.0.1', forwardedFor: '1.1.1.1, 203.0.113.7, 192.168.1.10' },
    '203.0.113.7',
  ],
  ['a client behind an IPv6 proxy', { peer: '2001:db8::5', forwardedFor: '2001:470::1' }, '2001:470::1'],
  ['a proxy seen as a mapped address', { peer: '::ffff:10.0.0.1', forwardedFor: '203.0.113.7' }, '203.0.113.7'],
  ['a trusted client', { peer: '::1', forwardedFor: '10.0.0.2' }, '10.0.0.2'],
  ['a hop that is no address', { peer: '10.0.0.1', forwardedFor: '203.0.113.7, unknown' }, '10.0.0.1'],
  ['a peer without an address', { peer: '', forwardedFor: null }, ''],
])('the address of %s', (_case, { peer, forwardedFor }, client) => {
  expect(proxies.clientAddress(peer, forwardedFor)).toBe(client);
});

test.each(['proxy.example.com', '10.0.0.0/33', '10.0.0.0/', '10.0.0.0/a'])('%s is no network', (network) => {
  const read = (): TrustedProxies => new TrustedProxies([network]);

  expect(read).toThrow(`TRUSTED_PROXIES must list IP addresses or networks, not "${network}".`);
});
