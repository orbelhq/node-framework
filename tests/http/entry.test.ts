import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { entryPointsOf } from '../../src/http/entry.ts';
import { route } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';

test('an API always has its probes, and shows its documents in debug only', () => {
  const pathsWith = (debug: boolean): string[] => [...entryPointsOf(new App(testConfig({ debug }))).keys()];

  expect(pathsWith(false)).toEqual(['/health', '/ready']);
  expect(pathsWith(true)).toEqual(['/health', '/ready', '/openapi.json', '/docs/client.js', '/docs']);
});

test('an entry point answers a GET alone, unless a route takes another method of its path', async () => {
  const app = new App(testConfig());
  const refused = await client(app).post('/health', {});
  const preflight = await app.fetch(new Request('http://localhost/ready', { method: 'OPTIONS' }));

  expect([refused.status, refused.headers.get('Allow')]).toEqual([405, 'GET, HEAD, OPTIONS']);
  expect([preflight.status, preflight.headers.get('Allow')]).toEqual([204, 'GET, HEAD, OPTIONS']);

  const own = app.routes(() => [route.post('/health').handle(() => undefined)]);

  expect((await client(own).post('/health', undefined)).status).toBe(204);
});
