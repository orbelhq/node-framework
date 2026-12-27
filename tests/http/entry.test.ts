import { expect, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { entryPointsOf } from '../../src/http/entry.ts';
import { route } from '../../src/routing/index.ts';
import { DatabaseSessions } from '../../src/session/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';
import { readLine } from '../log/lines.ts';
import { failuresOf } from './failures.ts';

test('an API always has its probes, and shows its documents in debug only', () => {
  const pathsWith = (debug: boolean): string[] => {
    const app = new App(testConfig({ debug }));

    return [...entryPointsOf(app, failuresOf([])).keys()];
  };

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
  const app = new App(testConfig({ accessLevel: 'info', writeLog: (line) => lines.push(line) }));

  await client(app).get('/health');
  expect(JSON.parse(lines.join(''))).toMatchObject({ level: 'info', message: 'request served', route: '/health' });
});

test('a slash at the end of an entry point counts for nothing', async () => {
  expect((await client(new App(testConfig())).get('/health/')).status).toBe(200);
});

test('a failure of what the API needs has its line, then the request has its own', async () => {
  const lines: string[] = [];
  const settings = testConfig({ accessLevel: 'info', writeLog: (line) => lines.push(line) });
  const app = new App(settings).checks(() => Promise.reject(new Error('down')));

  await app.fetch(new Request('http://localhost/ready'));

  expect(lines.map(readLine)).toMatchObject([
    { message: 'outage', route: '/ready', status: 503, origin: 'product' },
    { message: 'request served', route: '/ready', status: 503, origin: null },
  ]);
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
