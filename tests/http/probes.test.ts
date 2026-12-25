import { inspect } from 'node:util';

import { sql } from 'kysely';
import { expect, jest, test } from 'bun:test';

import { createConfig } from '../../src/config/index.ts';
import { type DatabaseDriver } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { App } from '../../src/http/app.ts';
import { healthy, isRead, readiness, Readiness } from '../../src/http/probes.ts';
import { type LogFields, Logger } from '../../src/log/index.ts';
import { route } from '../../src/routing/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { throttle } from '../../src/throttle/index.ts';

const request = new Request('http://localhost/ready');
const exchange = { request, url: new URL(request.url), id: 'abc', address: '127.0.0.1' };
const config = createConfig({ logger: new Logger('error', () => undefined) });

test('an instance is ready while its storage answers', async () => {
  const ready = await readiness(config, exchange, () => Promise.resolve(undefined));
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

test('the probes that come together share one check, and the next one makes its own', async () => {
  let checks = 0;
  const ready = new Readiness(async () => {
    checks += 1;
    await Promise.resolve();
  });

  await Promise.all(Array.from({ length: 100 }, () => ready.check()));
  expect(checks).toBe(1);
  await ready.check();
  expect(checks).toBe(2);
});

async function hangingProbe(ready: Readiness): Promise<number> {
  jest.useFakeTimers();

  const answer = readiness(config, exchange, () => ready.check().then(() => undefined));

  jest.advanceTimersByTime(5000);

  const { status } = await answer;

  jest.useRealTimers();

  return status;
}

test('a check that hangs is a 503 after 5 seconds, and the next probe tries again', async () => {
  let checks = 0;
  const ready = new Readiness(() => {
    checks += 1;

    return checks < 3 ? Promise.withResolvers<undefined>().promise : Promise.resolve();
  });

  expect([await hangingProbe(ready), await hangingProbe(ready), checks]).toEqual([503, 503, 2]);
  await ready.check();
  expect(checks).toBe(3);
});

test('a refused value is in no line of the log, for a logger of the project too', async () => {
  const fields: unknown[] = [];
  const say = (_message: string, record?: LogFields): void => {
    fields.push(record);
  };
  const refused = Object.assign(new Error('Key (email)=(ada@example.com)'), { severity: 'ERROR', code: '23505' });
  const failing = new App(testConfig({ logger: { debug: say, info: say, warn: say, error: say } }));

  failing.routes(() => [route.get('/users').handle(() => Promise.reject(refused))]);
  expect((await failing.fetch(new Request('http://localhost/users'))).status).toBe(500);
  expect(inspect(fields, { depth: 9 })).toContain('23505');
  expect(inspect(fields, { depth: 9 })).not.toContain('ada@example.com');
});

const warnings: string[] = [];
const server: DatabaseDriver = {
  ...sqlite,
  schemes: ['server'],
  open: () => sqlite.open('sqlite::memory:'),
  access: 'SELECT access FROM modes',
};
const replicated = new App(
  testConfig({ databaseUrl: 'server://main', logger: new Logger('warn', (line) => warnings.push(line)) }),
  [server],
);

async function readyWith(access: string): Promise<unknown> {
  await sql`UPDATE modes SET access = ${access}`.execute(replicated.database.queries);

  return (await replicated.fetch(request)).json();
}

test('a database that only reads leaves the API ready, says so in /ready, and is logged once', async () => {
  await sql`CREATE TABLE modes AS SELECT '' AS access`.execute(replicated.database.queries);

  for (const database of ['read_write', 'read_only', 'read_only', 'read_write']) {
    expect(await readyWith(database)).toEqual({
      data: { status: 'ok', ...(database === 'read_only' && { database }) },
    });
  }

  expect(warnings.map((line) => (JSON.parse(line) as { message: string }).message)).toEqual([
    'the database only reads',
    'the database takes writes again',
  ]);
});
