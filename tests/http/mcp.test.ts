import { expect, test } from 'bun:test';

import { answerMcp, mcpServer } from '../../src/http/mcp.ts';
import { RouteTools } from '../../src/mcp/index.ts';
import { testConfig } from '../../src/testing/index.ts';

const server = mcpServer(testConfig(), new RouteTools(() => Promise.resolve(new Response())));
const json = { 'Content-Type': 'application/json' };

function send(init: RequestInit, origin?: string): Promise<Response> {
  const request = new Request('http://localhost:8000/mcp', { method: 'POST', ...init });

  if (origin !== undefined) request.headers.set('Origin', origin);

  return answerMcp(server, { request, url: new URL(request.url), id: 'a', address: '' });
}

test('a message is answered in JSON, and a notification without a body', async () => {
  const ping = await send({ headers: json, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' }, 'http://localhost:8000');
  const note = await send({
    headers: { ...json, 'MCP-Protocol-Version': '2025-06-18' },
    body: '{"jsonrpc":"2.0","method":"a"}',
  });

  expect([ping.status, ping.headers.get('Content-Type')]).toEqual([200, 'application/json']);
  expect(await ping.json()).toMatchObject({ id: 1, result: {} });
  expect([note.status, await note.text()]).toEqual([202, '']);
});

test('a message that is not JSON gets an error of the protocol', async () => {
  const answer = await send({ headers: json, body: '{' });

  expect([answer.status, await answer.json()]).toEqual([
    400,
    { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
  ]);
});

test.each<[string, RequestInit & { origin?: string }, number]>([
  ['a GET', { method: 'GET' }, 405],
  ['a text', { body: '{}' }, 415],
  ['a page of another site', { headers: json, body: '{}', origin: 'https://evil.example' }, 403],
  ['a page without a site', { headers: json, body: '{}', origin: 'null' }, 403],
])('%s is refused', async (_case, { origin, ...init }, status) => {
  await expect(send(init, origin)).rejects.toMatchObject({ status });
});

const current = '2026-07-28';

/** A request that says its version in its body. */
function bodyOf(method: string, version: string, name?: string): string {
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientCapabilities': {},
  };

  return JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { name, _meta } });
}

const ping = '{"jsonrpc":"2.0","id":1,"method":"ping"}';
const version = { 'MCP-Protocol-Version': current };
const toPing = { ...version, 'Mcp-Method': 'ping' };
const toCall = { ...version, 'Mcp-Method': 'tools/call' };

test.each<[string, { headers: Record<string, string>; body: string }, [number, number?]]>([
  ['the same version and method', { headers: toPing, body: bodyOf('ping', current) }, [200]],
  [
    'a method in Base64',
    { headers: { ...version, 'Mcp-Method': '=?base64?cGluZw==?=' }, body: bodyOf('ping', current) },
    [200],
  ],
  ['no version', { headers: {}, body: bodyOf('ping', current) }, [400, -32020]],
  ['no method', { headers: version, body: bodyOf('ping', current) }, [400, -32020]],
  ['another method', { headers: toCall, body: bodyOf('ping', current) }, [400, -32020]],
  ['no name of the tool', { headers: toCall, body: bodyOf('tools/call', current, 'echo') }, [400, -32020]],
  [
    'the name of the tool',
    { headers: { ...toCall, 'Mcp-Name': 'echo' }, body: bodyOf('tools/call', current, 'echo') },
    [200, -32602],
  ],
  [
    'a version unknown',
    { headers: { 'MCP-Protocol-Version': '1999-01-01' }, body: bodyOf('ping', '1999-01-01') },
    [400, -32022],
  ],
  ['the current version, alone', { headers: version, body: ping }, [400, -32602]],
  ['an older version', { headers: { 'MCP-Protocol-Version': '2025-06-18' }, body: ping }, [200]],
  ['a version unknown, alone', { headers: { 'MCP-Protocol-Version': '1999-01-01' }, body: ping }, [400, -32022]],
  ['a method unknown', { headers: {}, body: '{"jsonrpc":"2.0","id":1,"method":"a"}' }, [404, -32601]],
  ['no message', { headers: {}, body: '{}' }, [400, -32600]],
])('headers with %s', async (_case, { headers, body }, [status, code]) => {
  const response = await send({ headers: { ...json, ...headers }, body });
  const { error } = (await response.json()) as { readonly error?: { readonly code: number } };

  expect([response.status, error?.code]).toEqual([status, code]);
});
