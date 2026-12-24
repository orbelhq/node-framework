import { expect, test } from 'bun:test';

import { createConfig } from '../../src/config/index.ts';
import { App } from '../../src/http/app.ts';
import { healthy, isRead, readiness } from '../../src/http/probes.ts';
import { Logger } from '../../src/log/index.ts';
import { route } from '../../src/routing/index.ts';
import { throttle } from '../../src/throttle/index.ts';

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

const lines: string[] = [];
const logger = new Logger('info', (line) => lines.push(line));
const app = new App(createConfig({ databaseUrl: 'sqlite::memory:', logger }));
const counter = { hit: (): Promise<number> => Promise.reject(new Error('redis://secret is down')) };

app.version(1, () => [
  route
    .get('/limited')
    .use(throttle({ requests: 5, seconds: 60, counter }))
    .handle(() => undefined),
  route.get('/free').handle(() => undefined),
]);

test('a limit whose shared counter is down answers 503, and leaves the probes and the other routes alone', async () => {
  const [limited, ...others] = await Promise.all(
    ['/v1/limited', '/ready', '/health', '/v1/free'].map((path) => app.fetch(new Request(`http://localhost${path}`))),
  );

  expect(limited?.status).toBe(503);
  expect(await limited?.text()).not.toContain('secret');
  expect(others.map(({ status }) => status)).toEqual([200, 200, 204]);
  expect(lines.filter((line) => line.includes('secret'))).toHaveLength(1);
});
