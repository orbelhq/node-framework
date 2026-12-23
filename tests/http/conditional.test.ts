import { expect, test } from 'bun:test';
import { z } from 'zod';

import { createConfig } from '../../src/config/index.ts';
import { PreconditionFailed, PreconditionRequired } from '../../src/problem/index.ts';
import { type Context, type Precondition, route, type RouteList, versioned } from '../../src/routing/index.ts';
import { App } from '../../src/http/app.ts';
import { Logger } from '../../src/log/index.ts';

const User = z.object({ id: z.int(), name: z.string() });

function newApp(): App {
  const logger = new Logger('error', () => undefined);

  return new App(createConfig({ databaseUrl: 'sqlite::memory:', logger })).version(4, seats);
}

function send(app: App, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, init));
}

class SeatTaken extends Error {}

const seat = { id: 7, name: 'Ada' };

function replace({ precondition }: Context<{ precondition: Precondition }>): typeof seat {
  precondition.on(User)(seat);

  return seat;
}

function book(): never {
  throw new SeatTaken('Seat 7 is taken.');
}

let writes = 0;

const Order = versioned(
  z.object({ status: z.string() }),
  (order: { version: number; status: string }) => order.version,
);

function orders(): RouteList {
  let order = { version: 1, status: 'placed' };

  return [
    route
      .post('/orders/7/{action}')
      .returns(Order)
      .requirePrecondition()
      .handle(({ params, precondition }) => {
        precondition.version(order.version);
        order = { version: order.version + 1, status: params.action };

        return order;
      }),
  ];
}

function seats(): RouteList {
  return [
    route
      .get('/seats/{id:int}')
      .returns(User)
      .handle(() => seat),
    route.put('/seats/{id:int}').returns(User).requirePrecondition().handle(replace),
    route.post('/seats/{id:int}/book').handle(book),
    route.put('/seats/{id:int}/name').handle(() => {
      writes += 1;
    }),
  ];
}

test('the tag of a read lets a change through, whose own tag is the one of the next read', async () => {
  const app = newApp();
  const tag = String((await send(app, '/v4/seats/7')).headers.get('ETag'));
  const put = (ifMatch: string): Promise<Response> =>
    send(app, '/seats/7', { method: 'PUT', headers: { 'If-Match': ifMatch, 'Accept-Version': '4' } });

  expect([(await put(tag)).headers.get('ETag'), (await put('"old"')).status]).toEqual([tag, 412]);
});

test('a 304 has the Vary of its 200', async () => {
  const read = (headers: Record<string, string>): Promise<Response> => send(newApp(), '/v4/seats/7', { headers });
  const fresh = await read({ 'Accept-Encoding': 'gzip' });
  const known = await read({ 'Accept-Encoding': 'gzip', 'If-None-Match': String(fresh.headers.get('ETag')) });

  expect([fresh.status, known.status]).toEqual([200, 304]);
  expect(known.headers.get('Vary')).toBe(fresh.headers.get('Vary'));
});

test('a PUT that must not write over a resource never runs on a route that does not check it', async () => {
  const response = await send(newApp(), '/v4/seats/7/name', { method: 'PUT', headers: { 'If-None-Match': '*' } });

  expect([response.status, writes]).toEqual([412, 0]);
});

test('a project names the 412 and the 428 of Orbel', async () => {
  const type = 'https://example.com/problems/stale';
  const app = newApp().problems(
    [PreconditionFailed, { status: 412, type, title: 'Read it again' }],
    [PreconditionRequired, { status: 428, type, title: 'Read it first' }],
  );
  const put = async (headers: Record<string, string>): Promise<unknown> =>
    (await send(app, '/v4/seats/7', { method: 'PUT', headers })).json();

  expect(await put({ 'If-Match': '"old"' })).toMatchObject({ status: 412, type, title: 'Read it again' });
  expect(await put({})).toMatchObject({ status: 428, type, title: 'Read it first' });
});

test('an error of a domain has the status that the project gives it', async () => {
  const app = newApp().problems([SeatTaken, 409]);
  const response = await send(app, '/v4/seats/7/book', { method: 'POST' });

  expect(await response.json()).toMatchObject({ status: 409, detail: 'Seat 7 is taken.' });
});

test('the tag of an action lets the next one through, without a read in between', async () => {
  const app = newApp().version(5, orders);
  const act = (action: string, tag: string): Promise<Response> =>
    send(app, `/v5/orders/7/${action}`, { method: 'POST', headers: { 'If-Match': tag } });
  const paid = await act('pay', '"1"');
  const sent = await act('send', String(paid.headers.get('ETag')));

  expect([paid, sent].map(({ status, headers }) => [status, headers.get('ETag')])).toEqual([
    [200, '"2"'],
    [200, '"3"'],
  ]);
  expect((await act('cancel', '"2"')).status).toBe(412);
});
