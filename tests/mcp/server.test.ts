import { expect, test } from 'bun:test';

import type { Fields } from '../../src/mcp/message.ts';
import { jsonResult, McpServer, type Toolbox } from '../../src/mcp/server.ts';
import { ArgumentError } from '../../src/mcp/tool.ts';

async function echo(given: Fields, context: string): Promise<Fields> {
  await Promise.resolve();

  if ('wrong' in given) {
    throw new ArgumentError('Give no wrong.');
  }

  return jsonResult(JSON.stringify({ given, context }), false);
}

const tools: Toolbox<string> = {
  list: (context) => Promise.resolve([{ name: 'echo', description: context }]),
  call: (name, given, context) => (name === 'echo' ? echo(given, context) : undefined),
};

function ask(method: string, params?: object): Promise<Fields | undefined> {
  const server = new McpServer({ name: 'Shop', version: '1.0.0' }, tools);

  return server.answer({ jsonrpc: '2.0', id: 1, method, params }, 'here');
}

test.each([
  ['2025-11-25', '2025-11-25'],
  ['2025-06-18', '2025-06-18'],
  ['2025-03-26', '2025-03-26'],
  ['2024-11-05', '2024-11-05'],
  ['1999-01-01', '2025-11-25'],
])('a client that asks for %s gets %s', async (protocolVersion, agreed) => {
  const serverInfo = { name: 'Shop', version: '1.0.0' };

  expect(await ask('initialize', { protocolVersion })).toEqual({
    jsonrpc: '2.0',
    id: 1,
    result: { protocolVersion: agreed, capabilities: { tools: {} }, serverInfo },
  });
});

test('the tools are listed and called with who asks', async () => {
  const value = { given: { a: 1 }, context: 'here' };

  expect(await ask('ping')).toMatchObject({ id: 1, result: {} });
  expect(await ask('tools/list')).toMatchObject({ result: { tools: [{ name: 'echo', description: 'here' }] } });
  expect(await ask('tools/call', { name: 'echo', arguments: { a: 1 } })).toMatchObject({
    result: { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false, structuredContent: value },
  });
});

test('a mistake in the arguments is a result, that the agent reads', async () => {
  expect(await ask('tools/call', { name: 'echo', arguments: { wrong: 1 } })).toMatchObject({
    result: { content: [{ text: 'Give no wrong.' }], isError: true },
  });
});

test.each([
  ['prompts/list', {}, -32601],
  ['tools/call', { name: 'none' }, -32602],
  ['tools/call', { name: 'echo', arguments: [] }, -32602],
])('%s with %j is an error of the protocol', async (method, params, code) => {
  expect(await ask(method, params)).toMatchObject({ id: 1, error: { code } });
});

test('a notification gets no answer, and a wrong message has no id', async () => {
  const server = new McpServer({ name: 'Shop', version: '1.0.0' }, tools);

  expect(await server.answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, '')).toBeUndefined();
  expect(await server.answer([], '')).toMatchObject({ id: null, error: { code: -32600 } });
});

test('a JSON that is no object is a text only', () => {
  expect(jsonResult('[1]', true)).toEqual({ content: [{ type: 'text', text: '[1]' }], isError: true });
});
