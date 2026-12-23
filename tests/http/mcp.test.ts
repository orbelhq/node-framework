import { expect, test } from 'bun:test';

import { McpServer, RouteTools } from '../../src/mcp/index.ts';
import { answerMcp } from '../../src/http/mcp.ts';

const server = new McpServer({ name: 'Shop', version: '1.0.0' }, new RouteTools(() => Promise.resolve(new Response())));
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

test.each<[string, RequestInit & { origin?: string }, number]>([
  ['a GET', { method: 'GET' }, 405],
  ['a text', { body: '{}' }, 415],
  ['a version that no one speaks', { headers: { ...json, 'MCP-Protocol-Version': '1999-01-01' }, body: '{}' }, 400],
  ['a page of another site', { headers: json, body: '{}', origin: 'https://evil.example' }, 403],
  ['a page without a site', { headers: json, body: '{}', origin: 'null' }, 403],
])('%s is refused', async (_case, { origin, ...init }, status) => {
  await expect(send(init, origin)).rejects.toMatchObject({ status });
});
