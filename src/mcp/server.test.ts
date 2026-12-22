import { expect, mock, test } from 'bun:test';

import { Problem } from '../problem/index.ts';
import type { Authenticator, Exchange, Route } from '../routing/index.ts';
import { McpServer } from './server.ts';

const guarded: Authenticator<unknown> = {
  authenticate: ({ headers }) => {
    if (!headers.has('Authorization')) throw new Problem(401);
    if (headers.get('Authorization') === 'broken') throw new Error('no disk');
  },
};

const routes: readonly Omit<Route, 'handle'>[] = [
  { method: 'GET', path: '/v1/users/{slug}', contract: { mcp: true } },
  { method: 'GET', path: '/v1/users/secret', contract: {} },
  { method: 'DELETE', path: '/v1/users/{id}', contract: { mcp: true, session: guarded } },
];

function newServer(send: () => Response = () => new Response('{"data":1}')): McpServer {
  const server = new McpServer({ title: 'Shop', version: '1.0.0' }, () => Promise.resolve(send()));

  routes.forEach((route) => {
    server.add({ ...route, handle: String });
  });

  return server;
}

function exchangeWith(headers: Record<string, string> = {}): Exchange {
  const request = new Request('http://localhost/mcp', { method: 'POST', headers });

  return { request, url: new URL(request.url), id: 'a', address: '' };
}

async function resultOf(server: McpServer, method: string, params: object = {}, exchange = exchangeWith()) {
  return (await server.answer(exchange, { jsonrpc: '2.0', id: 1, method, params })).message;
}

function textResult(text: string, isError: boolean): object {
  return { result: { content: [{ type: 'text', text }], isError } };
}

test.each([
  ['2025-06-18', '2025-06-18'],
  ['1999-01-01', '2025-11-25'],
])('a handshake that asks for %s agrees on %s', async (protocolVersion, agreed) => {
  expect(await resultOf(newServer(), 'initialize', { protocolVersion })).toMatchObject({
    id: 1,
    result: { protocolVersion: agreed, capabilities: { tools: {} }, serverInfo: { name: 'Shop', version: '1.0.0' } },
  });
  expect(await resultOf(newServer(), 'ping')).toMatchObject({ id: 1, result: {} });
});

test('a request that stands alone discovers the server, and has no handshake', async () => {
  const meta = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const answers = ['server/discover', 'initialize'].map((method) =>
    newServer().answer(exchangeWith({ 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method }), {
      jsonrpc: '2.0',
      id: 1,
      method,
      params: { _meta: meta },
    }),
  );

  expect(await Promise.all(answers)).toMatchObject([
    { status: 200, message: { result: { supportedVersions: ['2026-07-28', '2025-11-25', '2025-06-18'], ttlMs: 0 } } },
    { status: 404, message: { error: { code: -32601 } } },
  ]);
});

test('a client sees the tools that it may call', async () => {
  const open = { name: 'get_v1_users_slug' };

  expect(await resultOf(newServer(), 'tools/list')).toHaveProperty('result.tools', [expect.objectContaining(open)]);
  expect(await resultOf(newServer(), 'tools/list', {}, exchangeWith({ Authorization: 'a' }))).toHaveProperty(
    'result.tools.length',
    2,
  );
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
  const calls = [{ slug: 'secret' }, { slug: '..' }, { slug: '7' }, undefined].map((given) =>
    resultOf(newServer(send), 'tools/call', { name: 'get_v1_users_slug', arguments: given }),
  );

  expect(await Promise.all(calls)).toMatchObject([
    textResult('These arguments lead to another route.', true),
    textResult('The argument slug must be a text, and no dots alone.', true),
    textResult('These arguments lead to another route.', true),
    textResult('The argument slug must be a text, and no dots alone.', true),
  ]);
  expect(send).not.toHaveBeenCalled();
});

test.each([
  ['prompts/list', {}, -32601],
  ['tools/call', { name: 'none' }, -32602],
  ['tools/call', { name: 'get_v1_users_slug', arguments: [] }, -32602],
])('%s with %j is an error of the protocol', async (method, params, code) => {
  expect(await resultOf(newServer(), method, params)).toMatchObject({ id: 1, error: { code } });
});

test('a notification gets no message, and a wrong message has no id', async () => {
  const note = { jsonrpc: '2.0', method: 'notifications/initialized' };

  expect(await newServer().answer(exchangeWith(), note)).toEqual({ status: 202 });
  expect(await newServer().answer(exchangeWith(), [])).toMatchObject({
    status: 400,
    message: { id: null, error: { code: -32600 } },
  });
});

test('an error that is a fault of the API is left to it', async () => {
  const broken = newServer(() => {
    throw new Error('broken');
  });
  const call = { name: 'get_v1_users_slug', arguments: { slug: 'a' } };

  await expect(resultOf(broken, 'tools/call', call)).rejects.toThrow('broken');
});

test('two routes of the same tool name are refused', () => {
  const declare = (): void => {
    newServer().add({ method: 'GET', path: '/v1/users-slug', contract: { mcp: true }, handle: String });
  };

  expect(declare).toThrow('the same tool get_v1_users_slug');
});

test('a store of sessions that fails is an error, not a tool that is missing', async () => {
  const listed = resultOf(newServer(), 'tools/list', {}, exchangeWith({ Authorization: 'broken' }));

  await expect(listed).rejects.toThrow('no disk');
});
