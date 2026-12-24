import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { expect, test } from 'bun:test';

import { asksServer, hasBody, malformed, namedHost, toRequest } from '../../src/foundation/request.ts';

const { signal } = new AbortController();

// What toRequest reads of a message: its head, and its body as a stream.
function message(line: string, headers: IncomingMessage['headers'], body = ''): IncomingMessage {
  const [method, url] = line.split(' ');

  const headersDistinct = { host: [headers.host].flat().filter((host) => host !== undefined) };
  const head = { method, url, headers, headersDistinct };

  return Object.assign(Readable.from([Buffer.from(body)]), head) as unknown as IncomingMessage;
}

test('a message is a request with its headers and its body', async () => {
  const headers = { host: 'api.example.com:8000', 'content-length': '7', 'x-a': 'b', 'set-cookie': ['a', 'b'] };
  const request = toRequest(message('POST /v1/users?a=1', headers, '{"a":1}'), { id: 'r-1', signal });

  expect([request.method, request.url]).toEqual(['POST', 'http://api.example.com:8000/v1/users?a=1']);
  expect([request.headers.get('x-a'), await request.text()]).toEqual(['b', '{"a":1}']);
  expect(request.headers.get('X-Request-Id')).toBe('r-1');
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
  const { url, body } = toRequest(message('GET //other.example/a', {}), { id: 'r-1', signal });

  expect([url, body]).toEqual(['http://localhost//other.example/a', null]);
});

test.each([
  ['a host with a path', message('GET /a', { host: 'x/v1?' }), 400],
  ['a host with a user', message('GET /a', { host: 'user@x' }), 400],
  ['another form of target', message('GET *', { host: 'x' }), 400],
  ['a port that does not exist', message('GET /a', { host: 'x:99999' }), 400],
  ['a URL with a user', message('GET http://user@x/a', { host: 'x' }), 400],
  ['a URL without a host', message('GET http:///a', { host: 'x' }), 400],
  ['a fragment', message('GET /v1/items#/public', { host: 'x' }), 400],
  ['a URL with a fragment', message('GET http://x/health?a#b', { host: 'x' }), 400],
  ['TRACE', message('TRACE /a', { host: 'x' }), 501],
])('%s is malformed', (_case, sent, status) => {
  expect(malformed(sent)?.status).toBe(status);
});

test.each([
  ['GET http://api.example.com:8000/v1/users?a=1', 'http://api.example.com:8000/v1/users?a=1'],
  ['GET HTTPS://api.example.com', 'http://api.example.com/'],
  ['GET http://api.example.com?a=1', 'http://api.example.com/?a=1'],
])('%s asks for its own host', (line, url) => {
  const sent = message(line, { host: 'other.example' });

  const request = toRequest(sent, { id: 'r-1', signal });

  expect([malformed(sent), request.url]).toEqual([undefined, url]);
  expect(request.headers.get('host')).toStartWith('api.example.com');
});

test('OPTIONS * asks about the server', () => {
  const asked = ['OPTIONS *', 'OPTIONS /a'].map((line) => message(line, { host: 'x' }));

  expect([asked.map(asksServer), asked.map(malformed)]).toEqual([
    [true, false],
    [undefined, undefined],
  ]);
});

test('a host is a name or an address, with a port or without one', () => {
  const hosts = ['api.example.com', 'localhost:8000', '127.0.0.1', '[::1]:8000'];

  expect(hosts.map((host) => malformed(message('GET /', { host })))).toEqual(hosts.map(() => undefined));
  expect([namedHost(message('GET /', { host: 'x:80' })), namedHost(message('GET /', {}))]).toEqual(['x:80', undefined]);
});

test('two hosts are refused, as a proxy may have checked the other one', () => {
  const sent = Object.assign(message('GET /', { host: 'a.example' }), {
    headersDistinct: { host: ['a.example', 'b.example'] },
  });

  expect(malformed(sent)?.status).toBe(400);
});

test.each(['/v1/files/../users', '/v1/files/%2e%2E/users', '/v1/./users', '/v1\\\\users', '/v1/..?a=1'])(
  '%s leads nowhere, rather than to another path',
  (path) => {
    expect(malformed(message(`GET ${path}`, { host: 'x' }))?.status).toBe(404);
  },
);

test.each(['/v1/files/a..b', '/v1/files/...', '/v1/files/%5c', '/v1/files/%23b', '/v1/files?path=/../a'])(
  '%s is a path',
  (path) => {
    expect(malformed(message(`GET ${path}`, { host: 'x' }))).toBeUndefined();
  },
);
