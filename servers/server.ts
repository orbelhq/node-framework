// The API behind the server of Node.js, that the tests of `bun test` replace with the one of Bun.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { type AddressInfo, connect, createServer } from 'node:net';
import { text } from 'node:stream/consumers';
import { test } from 'node:test';

import { z } from 'zod';

import { App, route, run } from '@orbel/framework';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { testConfig } from '@orbel/framework/testing';

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');

  await once(server, 'listening');

  const { port } = server.address() as AddressInfo;

  server.close();
  await once(server, 'close');

  return port;
}

const config = testConfig({
  databaseUrl: String(process.env['DATABASE_URL']),
  host: '127.0.0.1',
  port: await freePort(),
});
const app = new App(config, [postgres, mysql]);
const sessions = app.sessions(z.object({ name: z.string() }));

app.version(1, () => [
  route
    .get('/me')
    .requireSession(sessions)
    .returns(z.object({ name: z.string() }))
    .handle(({ session }) => session.values),
  route
    .post('/photos')
    .body(z.object({ photo: z.file() }))
    .returns(z.object({ path: z.string() }))
    .handle(async ({ body }) => ({ path: await app.uploads.store(body.photo, 'photos') })),
]);

const running = run(app, 'servers/consumer');
const root = `http://127.0.0.1:${String(config.port)}`;

async function ready(attempts = 100): Promise<Response> {
  return fetch(`${root}/ready`).catch(async (error: unknown) => {
    if (attempts === 0) {
      throw error;
    }

    await new Promise((resolve) => setTimeout(resolve, 20));

    return ready(attempts - 1);
  });
}

await test('the server answers with its database', async () => {
  assert.equal((await ready()).status, 200);
});

await test('a session opens a route', async () => {
  const { token } = await sessions.start('1', { name: 'Ada' });
  const answer = await fetch(`${root}/v1/me`, { headers: { Authorization: `Bearer ${token}` } });

  assert.deepEqual(await answer.json(), { data: { name: 'Ada' } });
  assert.equal((await fetch(`${root}/v1/me`)).status, 401);
});

await test('a file is stored, found and deleted', async () => {
  const body = new FormData();

  body.append('photo', new File(['text'], 'notes.txt'));

  const answer = await fetch(`${root}/v1/photos`, { method: 'POST', body });
  const { data: stored } = z.object({ data: z.object({ path: z.string() }) }).parse(await answer.json());

  assert.match(String(app.uploads.locate(stored.path)), /photos.+\.txt$/);
  assert.equal(await app.uploads.delete(stored.path), true);
});

// What fetch never sends: the target as it is on the first line.
async function statusOf(line: string): Promise<string> {
  const socket = connect(Number(new URL(root).port), '127.0.0.1');

  socket.write(`${line} HTTP/1.1\r\nHost: other.example\r\nConnection: close\r\n\r\n`);

  return (await text(socket)).slice('HTTP/1.1 '.length, 'HTTP/1.1 200'.length);
}

await test('a target is a path, a whole URL or the server itself', async () => {
  assert.deepEqual(await Promise.all(['GET /health', `GET ${root}/health`, 'OPTIONS *', 'GET *'].map(statusOf)), [
    '200',
    '200',
    '204',
    '400',
  ]);
});

await test('a signal stops the server', async () => {
  process.kill(process.pid, 'SIGTERM');
  await running;
  await assert.rejects(fetch(`${root}/ready`));
});
