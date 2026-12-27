import { expect, test } from 'bun:test';
import { z } from 'zod';

import { type Config, createConfig } from '../../src/config/index.ts';
import { Problem } from '../../src/problem/index.ts';
import { created, type Middleware, route, type RouteList } from '../../src/routing/index.ts';
import { App } from '../../src/http/app.ts';
import { readLine } from '../log/lines.ts';

const User = z.object({ id: z.int(), name: z.string() });
const quiet = { databaseUrl: 'sqlite::memory:', logLevel: 'error' as const, writeLog: () => undefined };

function v1(): RouteList {
  return [
    route
      .get('/users/{id:int}')
      .returns(User)
      .handle(({ params }) => ({ id: params.id, name: 'Ada' })),
    route
      .post('/users')
      .body(z.object({ name: z.string() }))
      .creates(User)
      .handle(({ body }) => created({ id: 1, ...body })),
    route.get('/broken').handle(() => {
      throw new Error('secret');
    }),
  ];
}

function newApp(settings: Partial<Config> = {}): App {
  const app = new App(createConfig({ ...quiet, ...settings }));

  app.version(1, v1);

  return app;
}

function send(app: App, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, init));
}

const mark: Middleware = async (_exchange, next) => {
  const response = await next();

  response.headers.append('X-Mark', 'a');

  return response;
};

test('a route answers under the prefix of its version, or with Accept-Version', async () => {
  const app = newApp();
  const direct = await send(app, '/v1/users/7');
  const chosen = await send(app, '/users/7', { headers: { 'Accept-Version': '1' } });

  expect(await direct.json()).toEqual({ data: { id: 7, name: 'Ada' } });
  expect([chosen.status, chosen.headers.get('Vary')]).toEqual([200, 'Accept-Encoding, Accept-Version']);
  expect(app.endpoints.map(({ path }) => path)).toEqual(['/v1/users/{id:int}', '/v1/users', '/v1/broken']);
});

test('HEAD answers the headers of GET, without its body', async () => {
  const response = await send(newApp(), '/v1/users/7', { method: 'HEAD' });

  expect([response.status, response.headers.get('Content-Length'), await response.text()]).toEqual([200, '30', '']);
});

function longText(): RouteList {
  return [
    route
      .get('/long')
      .returns(z.string())
      .handle(() => 'a'.repeat(2000)),
  ];
}

test('a long response is compressed, with what the middlewares added', async () => {
  const app = newApp();

  app.use(mark);
  app.version(3, longText);

  const request = new Request('http://localhost/v3/long');

  // A Request refuses this header, unless it is added to it.
  request.headers.set('Accept-Encoding', 'gzip');

  const { headers } = await app.fetch(request);

  expect([headers.get('Content-Encoding'), headers.get('X-Mark')]).toEqual(['gzip', 'a']);
  expect(headers.get('ETag')).toMatch(/-gzip"$/);
});

test('a creation answers 201 with its location, under the path that was asked', async () => {
  const headers = { 'Content-Type': 'application/json' };
  const response = await send(newApp(), '/v1/users/', { method: 'POST', headers, body: '{"name":"Ada"}' });

  expect([response.status, response.headers.get('Location')]).toEqual([201, '/v1/users/1']);
  expect(await response.json()).toEqual({ data: { id: 1, name: 'Ada' } });
});

test('OPTIONS lists the methods of a path, and another method answers 405 with them', async () => {
  const options = await send(newApp(), '/v1/users/7', { method: 'OPTIONS' });
  const refused = await send(newApp(), '/v1/users', { method: 'PUT' });

  expect([options.status, options.headers.get('Allow')]).toEqual([204, 'GET, HEAD, OPTIONS']);
  expect([refused.status, refused.headers.get('Allow')]).toEqual([405, 'OPTIONS, POST']);
});

test.each(['/', '/v1/none', '/v1/users/abc', '/v2/users/7', '/health/x', '/openapi.json', '/docs'])(
  '%s answers 404',
  async (path) => {
    const response = await send(newApp(), path);

    expect([response.status, await response.json()]).toMatchObject([404, { detail: `No route matches "${path}".` }]);
  },
);

test('the middlewares run around every route, errors included, but not around /health', async () => {
  const app = newApp();

  app.use(mark);
  app.use(mark);

  const marks = await Promise.all(['/v1/users/7', '/v1/broken', '/none', '/health'].map((path) => markOf(app, path)));

  expect(marks).toEqual(['200 a, a', '500 a, a', '404 a, a', '200 null']);
});

async function markOf(app: App, path: string): Promise<string> {
  const { status, headers } = await send(app, path);

  return `${String(status)} ${String(headers.get('X-Mark'))}`;
}

test('/health answers a load balancer, never from a cache', async () => {
  const response = await send(newApp(), '/health');

  expect([response.headers.get('Cache-Control'), await response.json()]).toEqual([
    'no-store',
    { data: { status: 'ok' } },
  ]);
});

test('/ready says whether the database answers, and logs why it does not', async () => {
  const lines: string[] = [];
  const ready = newApp();
  const down = newApp({ databaseUrl: 'sqlite:/dev/null/none.sqlite', writeLog: (line) => lines.push(line) });

  expect(await (await send(ready, '/ready')).json()).toEqual({ data: { status: 'ok' } });
  expect(await (await send(down, '/ready')).json()).toMatchObject({
    status: 503,
    detail: 'What the API needs does not answer.',
  });
  expect(readLine(lines[0])).toMatchObject({ message: 'outage', route: '/ready', status: 503, origin: 'unknown' });
});

test('the OpenAPI document is served in debug only', async () => {
  const response = await send(newApp({ debug: true, name: 'Shop' }), '/openapi.json');

  expect(await response.json()).toMatchObject({
    info: { title: 'Shop', version: '1.0.0' },
    paths: { '/v1/users/{id}': { get: {} }, '/v1/users': { post: {} } },
  });
});

test('/docs shows the routes on a page, in debug only', async () => {
  const response = await send(newApp({ debug: true, name: 'Shop' }), '/docs');

  expect([response.status, response.headers.get('Content-Type')]).toEqual([200, 'text/html; charset=utf-8']);
  expect(await response.text()).toContain('/v1/users/{id}');
});

test('a deprecated version announces it on its own routes', async () => {
  const app = newApp();

  app.version(2, v1);
  app.deprecate(2, { since: new Date(0) });

  const [current, deprecated] = await Promise.all([send(app, '/v1/users/7'), send(app, '/v2/users/7')]);

  expect([current.headers.get('Deprecation'), deprecated.headers.get('Deprecation')]).toEqual([null, '@0']);
});

test('a version serves the routes of each of its modules', async () => {
  const app = newApp();

  app.version(3, v1, longText);

  const answers = await Promise.all([send(app, '/v3/users/7'), send(app, '/v3/long')]);

  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
});

test('a version is declared once, before it is deprecated', () => {
  const app = newApp();
  const declareAgain = (): void => {
    app.version(1, longText);
  };
  const deprecateUnknown = (): void => {
    app.deprecate(2, { since: new Date(0) });
  };

  expect(declareAgain).toThrow('The version 1 is declared twice.');
  expect(deprecateUnknown).toThrow('The version 2 is not open: call app.versions(2) before.');
});

test('each request is logged in debug level, by its route and without its address', async () => {
  const lines: string[] = [];
  const app = newApp({ logLevel: 'debug', writeLog: (line) => lines.push(line) });

  const id = '0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904';

  await send(app, '/v1/users/7?token=secret', { headers: { 'X-Request-Id': id } });

  expect(readLine(lines.join(''))).toMatchObject({
    message: 'request served',
    method: 'GET',
    route: '/v1/users/{id}',
    status: 200,
    request_id: id,
  });
  expect(lines.join('')).not.toContain('secret');
});

function callTool(app: App): Promise<Response> {
  const params = { name: 'get_v3_users_id', arguments: { id: 7 } };
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });

  return send(app, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
}

function v3(): RouteList {
  return [
    route
      .get('/users/{id:int}')
      .returns(User)
      .mcp()
      .handle(({ params }) => ({ id: params.id, name: 'Ada' })),
  ];
}

test('/mcp answers once a route is a tool', async () => {
  const app = newApp();
  const closed = await callTool(app);

  app.version(3, v3);

  expect(closed.status).toBe(404);
  expect(await (await callTool(app)).json()).toHaveProperty('result.content.0.text', '{"data":{"id":7,"name":"Ada"}}');
});

test('the middlewares run once around every message, the call of a tool included', async () => {
  const app = newApp();
  const paths: string[] = [];

  app.use((exchange, next) => {
    paths.push(exchange.url.pathname);

    return next();
  });
  app.version(3, v3);
  await callTool(app);

  expect(paths).toEqual(['/mcp']);
});

test('a middleware that refuses closes /mcp too', async () => {
  const app = newApp();

  app.use(() => {
    throw new Problem(401, 'Sign in.');
  });
  app.version(3, v3);

  expect((await callTool(app)).status).toBe(401);
});

test.each([0, -1, 1.5])('the version %p is refused at start', (number) => {
  expect(() => {
    newApp().version(number);
  }).toThrow('is not a whole number from 1');
});

function dated(): RouteList {
  return [
    route
      .get('/date')
      .returns(z.object({ at: z.date() }))
      .handle(() => ({ at: new Date() })),
  ];
}

test('a document that cannot be written is an error, and never cuts the connection', async () => {
  const lines: string[] = [];
  const app = newApp({ debug: true, logLevel: 'error' as const, writeLog: (line) => lines.push(line) });

  app.version(2, dated);

  expect((await send(app, '/openapi.json')).status).toBe(500);
  expect(lines.join('')).toContain('internal error');
});
