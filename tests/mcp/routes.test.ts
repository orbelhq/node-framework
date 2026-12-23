import { expect, mock, test } from 'bun:test';

import { Problem } from '../../src/problem/index.ts';
import type { Authenticator, Exchange, Route } from '../../src/routing/index.ts';
import { RouteTools } from '../../src/mcp/routes.ts';
import { McpServer } from '../../src/mcp/server.ts';

const guarded: Authenticator<unknown> = {
  authenticate: ({ headers }) => {
    if (!headers.has('Authorization')) throw new Problem(401);
    if (headers.get('Authorization') === 'broken') throw new Error('no disk');
  },
};

const routes: readonly Omit<Route, 'handle'>[] = [
  { method: 'GET', path: '/v1/users/{slug}', contract: { mcp: true } },
  { method: 'GET', path: '/v1/users/secret', contract: {} },
  { method: 'DELETE', path: '/v1/accounts/{id:int}', contract: { mcp: true, session: guarded } },
];

function newTools(send: () => Response): RouteTools {
  const tools = new RouteTools(() => Promise.resolve(send()));

  routes.forEach((route) => {
    tools.add({ ...route, handle: String });
  });

  return tools;
}

function newServer(send: () => Response = () => new Response('{"data":1}')): McpServer<Exchange> {
  return new McpServer({ name: 'Shop', version: '1.0.0' }, newTools(send));
}

function exchangeWith(headers: Record<string, string> = {}): Exchange {
  const request = new Request('http://localhost/mcp', { method: 'POST', headers });

  return { request, url: new URL(request.url), id: 'a', address: '' };
}

async function resultOf(server: McpServer<Exchange>, method: string, params: object = {}) {
  return (await server.answer({ jsonrpc: '2.0', id: 1, method, params }, exchangeWith()))?.message;
}

/** The tools that a client who sends an Authorization header sees. */
async function listedFor(server: McpServer<Exchange>, authorization: string) {
  const message = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

  return (await server.answer(message, exchangeWith({ Authorization: authorization })))?.message;
}

function textResult(text: string, isError: boolean): object {
  return { result: { content: [{ type: 'text', text }], isError } };
}

test('a client sees the tools that it may call', async () => {
  const open = { name: 'get_v1_users_slug' };

  expect(await resultOf(newServer(), 'tools/list')).toHaveProperty('result.tools', [expect.objectContaining(open)]);
  expect(await listedFor(newServer(), 'a')).toHaveProperty('result.tools.length', 2);
});

test('a call answers the text of its route, errors included', async () => {
  const call = { name: 'get_v1_users_slug', arguments: { slug: 'a' } };
  const missing = newServer(() => new Response('{"status":404}', { status: 404 }));
  const empty = newServer(() => new Response(null, { status: 204 }));

  expect(await resultOf(newServer(), 'tools/call', call)).toMatchObject(textResult('{"data":1}', false));
  expect(await resultOf(missing, 'tools/call', call)).toMatchObject(textResult('{"status":404}', true));
  expect(await resultOf(empty, 'tools/call', call)).toMatchObject(textResult('Done: 204, without a body.', false));
});

test('a call never reaches another route than the one of its tool', async () => {
  const send = mock(() => new Response());
  const calls = [{ slug: 'secret' }, { slug: '..' }, undefined].map((given) =>
    resultOf(newServer(send), 'tools/call', { name: 'get_v1_users_slug', arguments: given }),
  );

  expect(await Promise.all(calls)).toMatchObject([
    textResult('These arguments lead to another route.', true),
    textResult('The argument slug must be a text, and no dots alone.', true),
    textResult('The argument slug must be a text, and no dots alone.', true),
  ]);
  expect(send).not.toHaveBeenCalled();
});

test('an error that is a fault of the API is left to it', async () => {
  const broken = newServer(() => {
    throw new Error('broken');
  });
  const call = { name: 'get_v1_users_slug', arguments: { slug: 'a' } };

  await expect(resultOf(broken, 'tools/call', call)).rejects.toThrow('broken');
});

const empty = (): Response => new Response();

test('an API without a tool is closed', () => {
  const send = (): Promise<Response> => Promise.resolve(new Response());

  expect(new RouteTools(send).isOpen).toBe(false);
  expect(newTools(empty).isOpen).toBe(true);
});

test('two routes of the same tool name are refused', () => {
  const declare = (): void => {
    newTools(empty).add({
      method: 'GET',
      path: '/v1/users-slug',
      contract: { mcp: true },
      handle: String,
    });
  };

  expect(declare).toThrow('the same tool get_v1_users_slug');
});

test('a store of sessions that fails is an error, not a tool that is missing', async () => {
  const listed = listedFor(newServer(), 'broken');

  await expect(listed).rejects.toThrow('no disk');
});
