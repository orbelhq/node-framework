import { expect, test } from 'bun:test';

import { idOf, readCall, type RpcError } from './message.ts';

const versionKey = 'io.modelcontextprotocol/protocolVersion';
const meta = {
  [versionKey]: '2026-07-28',
  'io.modelcontextprotocol/clientCapabilities': {},
};
const mirrors = { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/call', 'Mcp-Name': 'a' };

function read(headers: Record<string, string>, message: object): unknown {
  return readCall(new Headers(headers), { jsonrpc: '2.0', id: 1, method: 'tools/call', ...message });
}

test('a request that stands alone repeats its version, its method and its tool in the headers', () => {
  const params = { name: 'a', _meta: meta };

  expect(read(mirrors, { params })).toEqual({ id: 1, method: 'tools/call', params, standalone: true });
});

test('a request after a handshake may name an older version', () => {
  const call = { id: 'x', method: 'ping', params: {}, standalone: false };

  expect(read({}, { id: 'x', method: 'ping' })).toEqual(call);
  expect(read({ 'MCP-Protocol-Version': '2025-06-18' }, { id: 'x', method: 'ping' })).toEqual(call);
});

test('a notification waits for no answer', () => {
  expect(read({}, { id: undefined, method: 'notifications/initialized' })).toBeUndefined();
});

test.each([[[]], [null], ['a'], [{}], [{ jsonrpc: '1.0', id: 1, method: 'a' }], [{ jsonrpc: '2.0', id: 1 }]])(
  '%j is no message',
  (message) => {
    const call = (): unknown => readCall(new Headers(), message);

    expect(call).toThrow('Send one JSON-RPC 2.0 request');
  },
);

function refusalOf(headers: Record<string, string>, message: object): unknown {
  try {
    return read(headers, message);
  } catch (error) {
    return (error as RpcError).init;
  }
}

test.each([
  ['an id that is no text nor number', {}, { id: null }, -32600],
  ['no _meta', mirrors, { params: { name: 'a' } }, -32602],
  ['no capabilities', mirrors, { params: { name: 'a', _meta: { [versionKey]: '2026-07-28' } } }, -32602],
  ['no header', {}, { params: { name: 'a', _meta: meta } }, -32020],
  ['the header of another tool', { ...mirrors, 'Mcp-Name': 'b' }, { params: { name: 'a', _meta: meta } }, -32020],
  ['an unknown version', { 'MCP-Protocol-Version': '1999-01-01' }, {}, -32022],
])('a request with %s is refused', (_case, headers, message, code) => {
  expect(refusalOf(headers, message)).toMatchObject({ code, status: 400 });
});

test('a version that no one speaks yet is refused with the ones that work', () => {
  const headers = { 'MCP-Protocol-Version': '2030-01-01', 'Mcp-Method': 'a' };
  const refusal = refusalOf(headers, { method: 'a', params: { _meta: { ...meta, [versionKey]: '2030-01-01' } } });
  const supported = ['2026-07-28', '2025-11-25', '2025-06-18'];

  expect(refusal).toEqual({ code: -32022, status: 400, more: { data: { supported, requested: '2030-01-01' } } });
});

test('an answer repeats the id that can be read', () => {
  expect([{ id: 1 }, { id: 'a' }, { id: {} }, []].map(idOf)).toEqual([1, 'a', null, null]);
});
