import { expect, test } from 'bun:test';

import { Link } from '../../src/http/chain.ts';
import { Dispatcher } from '../../src/http/dispatcher.ts';
import type { RoutedExchange } from '../../src/http/runner.ts';
import { type Exchange, route } from '../../src/routing/index.ts';
import { failuresOf } from './failures.ts';

const show = route.get('/users/{id:int}').handle(() => undefined);
const change = route.patch('/users/{id:int}').handle(() => undefined);

function newDispatcher(): Dispatcher {
  const dispatcher = new Dispatcher(new Map([['/health', undefined]]));
  const link = new Link<RoutedExchange>(({ params }) => Response.json(params), failuresOf([]));

  dispatcher.add(show, link);
  dispatcher.add(change, link);

  return dispatcher;
}

function ask(path: string, method = 'GET'): Exchange {
  const request = new Request(`http://localhost${path}`, { method });

  return { request, url: new URL(request.url), id: 'abc', address: '127.0.0.1' };
}

test('a request reaches the link of its route, with its parameters, and HEAD the one of GET', async () => {
  const dispatcher = newDispatcher();

  for (const method of ['GET', 'HEAD', 'PATCH']) {
    expect((await dispatcher.answer(ask('/users/7', method))).status).toBe(200);
  }

  expect(await (await dispatcher.answer(ask('/users/7'))).json()).toEqual({ id: 7 });
});

test.each([
  ['/users/7', 'GET, HEAD, OPTIONS, PATCH'],
  ['/health', 'GET, HEAD, OPTIONS'],
])('%s refuses another method, and lists those it takes', async (path, allowed) => {
  const dispatcher = newDispatcher();

  expect(() => dispatcher.answer(ask(path, 'DELETE'))).toThrow('The path does not answer DELETE.');
  expect((await dispatcher.answer(ask(path, 'OPTIONS'))).headers.get('Allow')).toBe(allowed);
});

test('a path that no route has is a 404', () => {
  expect(() => newDispatcher().answer(ask('/orders'))).toThrow('No route matches "/orders".');
});

test('the route that reads a URL is found, for its ETag', () => {
  const { request } = ask('/users/7', 'PATCH');
  const found = ['/users/7', '/orders'].map((path) => newDispatcher().findRead(request, ask(path).url)?.path);

  expect(found).toEqual(['/users/{id:int}', undefined]);
});
