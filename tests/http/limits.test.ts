import { expect, test } from 'bun:test';
import { z } from 'zod';

import { createConfig } from '../../src/config/index.ts';
import { App } from '../../src/http/app.ts';
import { limitBody } from '../../src/http/body.ts';
import { Logger } from '../../src/log/index.ts';
import { type Middleware, type Route, route, type RouteList } from '../../src/routing/index.ts';

const chunk = new Uint8Array(1 << 16);

// A handler that does not refuse a body of this size reads it whole.
const endless = 32 << 20;

/** A request whose body has these bytes, in chunks and without a Content-Length. */
function sent(path: string, bytes: number, headers: Record<string, string> = {}): Request {
  const chunks = Array.from({ length: Math.ceil(bytes / chunk.length) }, (_, index) =>
    chunk.subarray(0, bytes - index * chunk.length),
  );

  return new Request(`http://localhost${path}`, {
    method: 'POST',
    body: new Blob(chunks).stream(),
    headers,
    duplex: 'half',
  });
}

const readers: Readonly<Record<string, (request: Request) => Promise<unknown>>> = {
  bytes: (request) => request.arrayBuffer(),
  text: (request) => request.text(),
  json: (request) => request.json(),
  blob: (request) => request.blob(),
  form: (request) => request.formData(),
  copy: (request) => request.clone().arrayBuffer(),
};

const readsCopy: Middleware = async ({ request }, next) => {
  await request.clone().arrayBuffer();

  return next();
};

function rawRoute([name, read]: readonly [string, (request: Request) => Promise<unknown>]): Route {
  return route.post(`/${name}`).handle(async ({ request }) => {
    await read(request);
  });
}

function rawRoutes(): RouteList {
  return [
    ...Object.entries(readers).map(rawRoute),
    rawSmall,
    route
      .post('/photos')
      .body(z.object({ photo: z.file() }))
      .use(readsCopy)
      .handle(() => undefined),
  ];
}

const rawSmall = route
  .post('/small')
  .maxBody(10)
  .handle(async ({ request }) => {
    await request.arrayBuffer();
  });

function newApp(...middlewares: readonly Middleware[]): App {
  const logger = new Logger('error', () => undefined);

  return new App(createConfig({ databaseUrl: 'sqlite::memory:', logger })).use(...middlewares).routes(rawRoutes);
}

const form = { 'Content-Type': 'multipart/form-data; boundary=a' };

test.each(Object.keys(readers))('a handler that reads the %s of a body of 32 MiB answers 413', async (name) => {
  const response = await newApp().fetch(sent(`/${name}`, endless, form));

  expect(response.status).toBe(413);
});

test.each([
  ['/bytes', 128 << 10, 204],
  ['/bytes', (128 << 10) + 1, 413],
  ['/small', 10, 204],
  ['/small', 11, 413],
  ['/photos', (10 << 20) + 1, 413],
])('%s with a body of %d bytes answers %d', async (path, bytes, status) => {
  expect((await newApp().fetch(sent(path, bytes, form))).status).toBe(status);
});

test('a middleware that reads the body of a path without a route is refused too', async () => {
  expect((await newApp(readsCopy).fetch(sent('/nowhere', endless))).status).toBe(413);
});

test('a body that announces few bytes is given as it is, and its signal is kept', () => {
  const leaving = new AbortController();
  const given = new Request('http://localhost/', { method: 'POST', body: 'ab', signal: leaving.signal });

  given.headers.set('Content-Length', '2');
  expect(limitBody(given, 2)).toBe(given);

  const limited = limitBody(given, 1);

  leaving.abort();
  expect([limited === given, limited.signal.aborted]).toEqual([false, true]);
});
