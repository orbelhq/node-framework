import { expect, test } from 'bun:test';

import type { Exchange, Middleware } from '../../src/routing/index.ts';
import { chain, Link } from '../../src/http/chain.ts';
import { failuresOf } from './failures.ts';

const request = new Request('http://localhost/');
const exchange: Exchange = { request, url: new URL(request.url), id: 'a', address: '127.0.0.1' };

const failures = failuresOf([], { debug: true });

/** The text of a route, or the detail of the problem that answers an error. */
async function textOf(response: Response): Promise<string> {
  const text = await response.text();

  return response.ok ? text : (JSON.parse(text) as { detail: string }).detail;
}

function wrap(name: string): Middleware {
  return async (_exchange, next) => new Response(`${name}(${await textOf(await next())})`);
}

test('the first middleware is the outermost', async () => {
  const last = new Link(() => new Response('route'), failures);
  const response = await chain([wrap('a'), wrap('b')], last).answer(exchange);

  expect(await response.text()).toBe('a(b(route))');
});

test('a middleware gets the response of an error, never the error', async () => {
  const last = new Link(() => Promise.reject(new Error('no')), failures);
  const response = await chain([wrap('a')], last).answer(exchange);

  expect(await response.text()).toBe('a(no)');
});

test('a middleware may answer by itself, or fail', async () => {
  const last = new Link(() => new Response('route'), failures);
  const refuse: Middleware = () => new Response('refused');
  const fail: Middleware = () => {
    throw new TypeError('bad');
  };

  expect(await (await chain([refuse], last).answer(exchange)).text()).toBe('refused');
  expect(await (await chain([wrap('a'), fail], last).answer(exchange)).text()).toBe('a(bad)');
});
