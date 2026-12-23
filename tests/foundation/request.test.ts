import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { expect, test } from 'bun:test';

import { hasBody, malformed, requestedHost, toRequest } from '../../src/foundation/request.ts';

const { signal } = new AbortController();

// What toRequest reads of a message: its head, and its body as a stream.
function message(line: string, headers: IncomingMessage['headers'], body = ''): IncomingMessage {
  const [method, url] = line.split(' ');

  return Object.assign(Readable.from([Buffer.from(body)]), { method, url, headers }) as unknown as IncomingMessage;
}

test('a message is a request with its headers and its body', async () => {
  const headers = { host: 'api.example.com:8000', 'content-length': '7', 'x-a': 'b', 'set-cookie': ['a', 'b'] };
  const request = toRequest(message('POST /v1/users?a=1', headers, '{"a":1}'), signal);

  expect([request.method, request.url]).toEqual(['POST', 'http://api.example.com:8000/v1/users?a=1']);
  expect([request.headers.get('x-a'), await request.text()]).toEqual(['b', '{"a":1}']);
});

test.each([
  ['POST', { 'transfer-encoding': 'chunked' }, true],
  ['DELETE', { 'content-length': '0' }, false],
  ['DELETE', {}, false],
  ['GET', { 'content-length': '7' }, false],
])('%s with %j has a body: %p', (method, headers, expected) => {
  expect(hasBody(message(`${method} /`, headers))).toBe(expected);
});

test('a GET has no body, and HTTP/1.0 no host', () => {
  const { url, body } = toRequest(message('GET //other.example/a', {}), signal);

  expect([url, body]).toEqual(['http://localhost//other.example/a', null]);
});

test.each([
  ['a host with a path', message('GET /a', { host: 'x/v1?' }), 400],
  ['a host with a user', message('GET /a', { host: 'user@x' }), 400],
  ['another form of target', message('OPTIONS *', { host: 'x' }), 400],
  ['TRACE', message('TRACE /a', { host: 'x' }), 501],
])('%s is malformed', (_case, sent, status) => {
  expect(malformed(sent)?.status).toBe(status);
});

test('a host is a name or an address, with a port or without one', () => {
  const hosts = ['api.example.com', 'localhost:8000', '127.0.0.1', '[::1]:8000'];

  expect(hosts.map((host) => malformed(message('GET /', { host })))).toEqual(hosts.map(() => undefined));
  expect(requestedHost(message('GET /', { host: 'localhost:8000' }))).toBe('localhost:8000');
});
