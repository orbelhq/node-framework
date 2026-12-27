import { expect, test } from 'bun:test';
import { z } from 'zod';

import { App, logOf } from '../../src/http/index.ts';
import { IdempotencyKeys } from '../../src/idempotency/index.ts';
import { TrackedRequest } from '../../src/log/index.ts';
import { type Middleware, route, type RouteList } from '../../src/routing/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { Gate } from '../../src/http/gate.ts';
import { readLine } from '../log/lines.ts';
import { failuresOf } from './failures.ts';

const id = '0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904';
const trace = '4bf92f3577b34da6a3ce929d0e0e4736';
const Customer = z.object({ email: z.string() });

class CardMissing extends Error {}

function customerRoutes({ logger }: App): RouteList {
  return [
    route
      .get('/customers/{email}')
      .returns(Customer)
      .mcp()
      .handle(({ params: { email } }) => {
        logger.info('customer read', { rank: 1 });

        return { email };
      }),
    route.get('/customers/{email}/card').handle(({ params: { email } }) => {
      throw new CardMissing(`No card for ${email}`);
    }),
  ];
}

function newApp(lines: string[]): App {
  const settings = { logLevel: 'debug', writeLog: (line: string) => lines.push(line) } as const;

  return new App(testConfig(settings)).version(1, customerRoutes);
}

function send(app: App, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, init));
}

/** Sends a GET to a gate with one entry point and one route, inside this middleware. */
function gateInside(middleware: Middleware): (path: string) => Promise<Response> {
  const app = new App(testConfig({ writeLog: () => undefined }));
  const { config } = app;
  const entryPoints = new Map([['/health', () => new Response('up')]]);
  const keys = new IdempotencyKeys(app.database, 60, app.logger);
  const gate = new Gate({ config, logger: logOf(app), keys, entryPoints, failures: failuresOf([]) });

  gate.add(route.get('/orders').handle(() => new Response('orders')));
  gate.use([middleware]);

  return (path) => {
    const request = new Request(`http://localhost${path}`);
    const exchange = { request, url: new URL(request.url), id, address: '127.0.0.1' };

    return gate.answer(exchange, new TrackedRequest({ id, method: 'GET' }));
  };
}

test('the entry points answer before the middlewares, a route and an unknown address inside them', async () => {
  const seen: string[] = [];
  const ask = gateInside(({ url }, next) => {
    seen.push(url.pathname);

    return next();
  });

  expect(await (await ask('/health')).text()).toBe('up');
  expect(await (await ask('/orders')).text()).toBe('orders');
  expect((await ask('/none')).status).toBe(404);
  expect(seen).toEqual(['/orders', '/none']);
});

test('every line of a request has its id, its trace and its route', async () => {
  const lines: string[] = [];
  const headers = { 'X-Request-Id': id, traceparent: `00-${trace}-00f067aa0ba902b7-01` };
  const response = await send(newApp(lines), '/v1/customers/ada', { headers });

  expect(response.headers.get('X-Request-Id')).toBe(id);
  expect(lines.map(readLine)).toMatchObject(
    ['customer read', 'request served'].map((message) => ({
      ...{ message, request_id: id, trace_id: trace, method: 'GET', route: '/v1/customers/{email}' },
    })),
  );
});

test('no line holds what a client sent, nor the text of an error', async () => {
  const lines: string[] = [];
  const app = newApp(lines);
  const email = 'ada@example.com';

  await send(app, `/v1/customers/${email}/card?email=${email}`, { headers: { 'X-Request-Id': email } });
  await send(app, `/${email}`, { method: 'POST', body: email });

  expect(lines.map(readLine)).toMatchObject([
    { message: 'internal error', status: 500, origin: 'product', error: { type: 'CardMissing' } },
    { message: 'request served', route: '/v1/customers/{email}/card', status: 500 },
    { message: 'request served', route: 'unmatched', status: 404 },
  ]);
  expect(lines.join('')).not.toContain('ada');
});

test('a method that a route does not take keeps the route of its line', async () => {
  const lines: string[] = [];

  await send(newApp(lines), '/v1/customers/ada', { method: 'DELETE' });

  expect(readLine(lines[0])).toMatchObject({ method: 'DELETE', route: '/v1/customers/{email}', status: 405 });
});

test('the call of a tool logs with its own route, under the id of its message', async () => {
  const lines: string[] = [];
  const params = { name: 'get_v1_customers_email', arguments: { email: 'ada' } };
  const headers = { 'Content-Type': 'application/json', 'X-Request-Id': id };
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });

  await send(newApp(lines), '/mcp', { method: 'POST', headers, body });

  expect(lines.map(readLine)).toMatchObject([
    { message: 'customer read', request_id: id, method: 'GET', route: '/v1/customers/{email}' },
    { message: 'request served', request_id: id, method: 'POST', route: '/mcp' },
  ]);
});
