import { once } from 'node:events';
import { createServer, type IncomingMessage, request as sendRequest, type ServerResponse } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { text } from 'node:stream/consumers';
import { afterAll, expect, test } from 'bun:test';
import { z } from 'zod';

import { type Config, createConfig } from '../../src/config/index.ts';
import { App } from '../../src/http/index.ts';
import { Problem } from '../../src/problem/index.ts';
import { created, type Exchange, route, type RouteList } from '../../src/routing/index.ts';
import { createListener, isLoopback } from '../../src/foundation/listener.ts';
import { readLine } from '../log/lines.ts';

const waiting = Promise.withResolvers<AbortSignal>();
const lines: string[] = [];
const Note = z.object({ text: z.string() });

function cutStream(): ReadableStream {
  return new ReadableStream({ pull: () => Promise.reject(new Error('cut')) });
}

const app = newApp({});
const server = createServer(createListener(app)).listen(0, '127.0.0.1');

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

function neverAnswer({ request }: Exchange): Promise<undefined> {
  waiting.resolve(request.signal);

  return Promise.withResolvers<undefined>().promise;
}

function noteRoutes(): RouteList {
  return [
    route
      .post('/notes')
      .body(Note)
      .creates(Note)
      .handle(({ body }) => created(body, 1)),
    route
      .get('/address')
      .returns(Note)
      .handle(({ address }) => ({ text: address })),
    route.get('/unwritable').handle(() => {
      throw new Problem(409, '', { extensions: { large: 1n } });
    }),
    route.get('/cut').handle(() => new Response(cutStream())),
    route.get('/left').handle(neverAnswer),
  ];
}

function newApp(settings: Partial<Config>): App {
  const log = { logLevel: 'info', writeLog: (line: string) => lines.push(line) } as const;
  const built = new App(createConfig({ databaseUrl: 'sqlite::memory:', ...log, ...settings }));

  built.version(1, noteRoutes);

  return built;
}

function urlOf(path: string, { address, port } = server.address() as AddressInfo): string {
  return `http://${address}:${String(port)}${path}`;
}

// The server of Bun refuses this target before the listener: servers/server.ts sends it to Node.js.
test('OPTIONS * answers without a route', async () => {
  const listener = createListener(app);
  const whole = createServer((message, out) => {
    listener(Object.assign(message, { url: '*' }), out);
  }).listen(0, '127.0.0.1');

  await once(whole, 'listening');

  const { status } = await fetch(urlOf('/', whole.address() as AddressInfo), { method: 'OPTIONS' });

  whole.close();
  expect(status).toBe(204);
});

test('a request goes through the application and back', async () => {
  const headers = { 'Content-Type': 'application/json' };
  const response = await fetch(urlOf('/v1/notes'), { method: 'POST', headers, body: '{"text":"é"}' });

  expect([response.status, response.headers.get('Location')]).toEqual([201, '/v1/notes/1']);
  expect(await response.json()).toEqual({ data: { text: 'é' } });
});

test('the application knows the address of the client, and HEAD has no body', async () => {
  const response = await fetch(urlOf('/v1/address'));
  const head = await fetch(urlOf('/v1/address'), { method: 'HEAD' });

  expect(await response.json()).toEqual({ data: { text: '127.0.0.1' } });
  expect([head.status, await head.text()]).toEqual([200, '']);
  expect(head.headers.get('Content-Length')).toBe(response.headers.get('Content-Length'));
});

test('an error that cannot be written answers a bare 500, and is logged', async () => {
  const response = await fetch(urlOf('/v1/unwritable'));

  expect(await response.json()).toMatchObject({ type: 'about:blank', title: 'Internal Server Error', status: 500 });
  expect(lines.join('')).toContain('internal error');
});

test('a body that was not read closes the connection, one that was read keeps it', async () => {
  const send = (path: string, type: string): Promise<Response> =>
    fetch(urlOf(path), { method: 'POST', headers: { 'Content-Type': type }, body: '{"text":"a"}' });
  const refused = await Promise.all([send('/none', 'application/json'), send('/v1/notes', 'text/plain')]);

  expect(refused.map(({ status, headers }) => [status, headers.get('Connection')])).toEqual([
    [404, 'close'],
    [415, 'close'],
  ]);
  expect((await send('/v1/notes', 'application/json')).headers.get('Connection')).not.toBe('close');
});

test('a body that fails cuts the response, and the server goes on', async () => {
  await expect(fetch(urlOf('/v1/cut')).then((response) => response.text())).rejects.toThrow();

  expect(readLine(lines.at(-1))).toMatchObject({ message: 'response cut', route: '/v1/cut' });
  expect((await fetch(urlOf('/health'))).status).toBe(200);
});

async function statusFor(host: string, target: App, path = '/v1/address'): Promise<number | undefined> {
  const local = createServer(createListener(target)).listen(0, '127.0.0.1');

  await once(local, 'listening');

  const { port } = local.address() as AddressInfo;
  const sent = sendRequest({ port, path, headers: { Host: host } }).end();
  const [response] = (await once(sent, 'response')) as [IncomingMessage];

  await text(response);
  local.close();

  return response.statusCode;
}

test('in debug, only this computer is answered, and a probe whatever its host', async () => {
  const debug = newApp({ debug: true, host: '0.0.0.0' });
  const probes = [await statusFor('10.0.0.7', debug, '/health'), await statusFor('10.0.0.7', debug, '/ready')];

  expect([await statusFor('localhost', debug), await statusFor('evil.example', debug)]).toEqual([200, 421]);
  expect([await statusFor('evil.example', app), await statusFor('a/b', app)]).toEqual([200, 400]);
  expect(probes).toEqual([200, 200]);
});

test('the hosts of the settings are the only ones answered, with this computer', async () => {
  const listed = newApp({ hosts: ['api.example.com'] });
  const statuses = [];

  for (const host of ['API.example.com:8000', 'localhost', 'evil.example']) {
    statuses.push(await statusFor(host, listed));
  }

  expect(statuses).toEqual([200, 200, 421]);
  expect(await statusFor('evil.example', listed, 'http://api.example.com/v1/address')).toBe(200);
  expect(await statusFor('api.example.com', listed, 'http://evil.example/v1/address')).toBe(421);
});

test('a request without a host, of HTTP/1.0, is refused where the hosts are listed', async () => {
  const listed = createServer(createListener(newApp({ hosts: ['api.example.com'] }))).listen(0, '127.0.0.1');

  await once(listed, 'listening');

  const client = connect((listed.address() as AddressInfo).port, '127.0.0.1');

  client.write('GET /v1/address HTTP/1.0\r\n\r\n');
  expect(await text(client)).toStartWith('HTTP/1.1 421');
  listed.close();
});

test('this computer has several names', () => {
  expect(['localhost', '127.0.0.1', '127.9.9.9', '::1', '[::1]'].every(isLoopback)).toBe(true);
  expect(['0.0.0.0', '127.0.0.1.evil.example', 'localhost.evil.example', ''].some(isLoopback)).toBe(false);
});

test('the request of a client that leaves is aborted', async () => {
  const sent = sendRequest(urlOf('/v1/left')).on('error', () => undefined);

  sent.end();

  const signal = await waiting.promise;

  expect(signal.aborted).toBe(false);
  sent.destroy();
  await once(signal, 'abort');
  expect(signal.aborted).toBe(true);
});

test('an answer that comes too late is cut', async () => {
  const { timeouts } = createConfig();
  const late = createServer(createListener(newApp({ timeouts: { ...timeouts, write: 0.01 } }))).listen(0, '127.0.0.1');

  await once(late, 'listening');

  const id = '0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904';
  const url = urlOf('/v1/left?token=secret', late.address() as AddressInfo);

  await expect(fetch(url, { headers: { 'X-Request-Id': id } })).rejects.toThrow();
  late.close();
  expect(readLine(lines.at(-1))).toMatchObject({
    message: 'response cut after WRITE_TIMEOUT',
    request_id: id,
    method: 'GET',
    route: '/v1/left',
  });
});

/** Opens a server whose route answers once its client left, and gives the end of that connection. */
async function leave(answer: Promise<Response>): Promise<void> {
  const slow = newApp({}).routes(() => [route.get('/slow').handle(() => answer)]);
  const local = createServer(createListener(slow)).listen(0, '127.0.0.1');

  await once(local, 'listening');

  const arrived = once(local, 'request');
  const sent = sendRequest(urlOf('/slow', local.address() as AddressInfo)).on('error', () => undefined);

  sent.end();

  const [, out] = (await arrived) as [IncomingMessage, ServerResponse];

  sent.destroy();
  await once(out, 'close');
  local.close();
}

test('an answer that is ready once the client has left is dropped without a word', async () => {
  const [late, dropped] = [Promise.withResolvers<Response>(), Promise.withResolvers<undefined>()];
  const cancel = (): void => {
    dropped.resolve(undefined);
  };

  lines.length = 0;
  await leave(late.promise);
  late.resolve(new Response(new ReadableStream({ cancel })));
  await dropped.promise;
  await new Promise(setImmediate);
  expect(lines).toEqual([]);
});

test('a refusal before the application has an id and a line, without its address', async () => {
  const guarded = createServer(createListener(newApp({ hosts: ['api.example.com'], accessLevel: 'info' })));

  await once(guarded.listen(0, '127.0.0.1'), 'listening');

  const { port } = guarded.address() as AddressInfo;
  const sent = sendRequest({ port, path: '/v1/notes/ada', headers: { Host: 'evil.example' } }).end();
  const [response] = (await once(sent, 'response')) as [IncomingMessage];

  await text(response);
  guarded.close();

  const line = readLine(lines.at(-1));

  expect(line).toMatchObject({ message: 'request served', route: 'unmatched', status: 421 });
  expect(line.request_id).toBe(String(response.headers['x-request-id']));
});
