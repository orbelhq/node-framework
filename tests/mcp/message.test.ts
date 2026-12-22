import { expect, test } from 'bun:test';

import { idOf, readCall } from '../../src/mcp/message.ts';

test('a request gives its id, its method and its params', () => {
  const call = { id: 'x', method: 'tools/call', params: { name: 'a' } };

  expect(readCall({ jsonrpc: '2.0', ...call })).toEqual(call);
  expect(readCall({ jsonrpc: '2.0', id: 1, method: 'ping' })).toEqual({ id: 1, method: 'ping', params: {} });
});

test('a notification waits for no answer', () => {
  expect(readCall({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeUndefined();
});

test.each([
  [[]],
  [null],
  ['a'],
  [{}],
  [{ jsonrpc: '1.0', id: 1, method: 'a' }],
  [{ jsonrpc: '2.0', id: 1 }],
  [{ jsonrpc: '2.0', id: null, method: 'a' }],
])('%j is no message', (message) => {
  const call = (): unknown => readCall(message);

  expect(call).toThrow(expect.objectContaining({ code: -32600 }));
});

test('an answer repeats the id that can be read', () => {
  expect([{ id: 1 }, { id: 'a' }, { id: {} }, []].map(idOf)).toEqual([1, 'a', null, null]);
});
