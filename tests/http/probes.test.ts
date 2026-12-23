import { expect, test } from 'bun:test';

import { createConfig, Logger } from '../../src/config/index.ts';
import { healthy, isRead, readiness } from '../../src/http/probes.ts';

const request = new Request('http://localhost/ready');
const exchange = { request, url: new URL(request.url), id: 'abc', address: '127.0.0.1' };
const config = createConfig({ logger: new Logger('error', () => undefined) });

test('an instance is ready while its storage answers', async () => {
  const ready = await readiness(config, exchange, () => Promise.resolve());
  const waiting = await readiness(config, exchange, () => Promise.reject(new Error('password of ada refused')));

  expect([healthy().status, ready.status, waiting.status]).toEqual([200, 200, 503]);
  expect(await waiting.text()).not.toContain('password');
});

test('a GET and a HEAD only read', () => {
  const reads = ['GET', 'HEAD', 'POST', 'OPTIONS'].map((method) =>
    isRead(new Request('http://localhost/', { method })),
  );

  expect(reads).toEqual([true, true, false, false]);
});
