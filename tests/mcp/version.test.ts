import { expect, test } from 'bun:test';

import type { Call } from '../../src/mcp/message.ts';
import { agreeOn, checkHeaders, checkMeta, versions } from '../../src/mcp/version.ts';

function callOf(version?: string): Call {
  const _meta = { 'io.modelcontextprotocol/protocolVersion': version };

  return { id: 1, method: 'ping', params: { _meta } };
}

test('the handshake gives the version asked for, and never the one without a handshake', () => {
  expect(versions.map(agreeOn)).toEqual(['2025-11-25', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);
  expect([undefined, 7].map(agreeOn)).toEqual(['2025-11-25', '2025-11-25']);
});

test('a request says its version and its capabilities, or neither', () => {
  expect(() => {
    checkMeta(callOf());
  }).not.toThrow();
  expect(() => {
    checkMeta(callOf('2026-07-28'));
  }).toThrow('_meta must hold io.modelcontextprotocol/clientCapabilities.');
});

test('a client of an older version names in its headers one that the server speaks', () => {
  const check = (version: string): void => {
    checkHeaders(callOf(), new Headers({ 'MCP-Protocol-Version': version }));
  };

  expect(() => {
    checkHeaders(callOf(), new Headers());
    check('2025-03-26');
  }).not.toThrow();
  expect(() => {
    check('2020-01-01');
  }).toThrow('Unsupported protocol version');
  expect(() => {
    check('2026-07-28');
  }).toThrow('_meta must hold io.modelcontextprotocol/protocolVersion.');
});
