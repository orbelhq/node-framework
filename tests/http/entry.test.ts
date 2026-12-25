import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { entryPointsOf } from '../../src/http/entry.ts';
import { Logger } from '../../src/log/index.ts';
import { route } from '../../src/routing/index.ts';
import { DatabaseSessions } from '../../src/session/index.ts';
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

test('/ready and the start of the server also wait for what the project checks', async () => {
  const app = new App(testConfig()).checks(() => Promise.reject(new Error('The queue is down.')));

  expect((await client(app).get('/ready')).status).toBe(503);
  await expect(app.open()).rejects.toThrow('The queue is down.');
});

test('an API whose table of sessions is missing is not ready', async () => {
  const app = new App(testConfig());

  app.sessionStore(new DatabaseSessions(app.database));
  expect((await client(app).get('/ready')).status).toBe(503);
  await expect(app.open()).rejects.toThrow('The API needs the table sessions');
});

test('each request is logged at the level of the settings', async () => {
  const lines: string[] = [];
  const app = new App(testConfig({ accessLevel: 'info', logger: new Logger('info', (line) => lines.push(line)) }));

  await client(app).get('/health');
  expect(JSON.parse(lines.join(''))).toMatchObject({ level: 'info', message: 'request', path: '/health' });
});

test('a slash at the end of an entry point counts for nothing', async () => {
  expect((await client(new App(testConfig())).get('/health/')).status).toBe(200);
});

test('the project gives the logger that it already uses', async () => {
  const records: string[] = [];
  const say = (message: string): void => {
    records.push(message);
  };
  const logger = { debug: say, info: say, warn: say, error: say };
  const app = new App(testConfig({ logger, accessLevel: 'info' })).checks(() => Promise.reject(new Error('down')));

  await app.fetch(new Request('http://localhost/ready'));

  expect(records).toEqual(['outage', 'request']);
});

test('the probes that reach /ready together make one check', async () => {
  let checks = 0;
  const app = new App(testConfig()).checks(async () => {
    checks += 1;
    await Promise.resolve();
  });
  const answers = await Promise.all(Array.from({ length: 50 }, () => client(app).get('/ready')));

  expect([new Set(answers.map(({ status }) => status)), checks]).toEqual([new Set([200]), 1]);
});
