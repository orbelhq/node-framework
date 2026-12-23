import { expect, test } from 'bun:test';

import { z } from 'zod';

import { createConfig } from '../../src/config/index.ts';
import { App } from '../../src/http/index.ts';
import { Logger } from '../../src/log/index.ts';
import { answerOf, client, testClient } from '../../src/testing/client.ts';

function echo(): App {
  const app = new App(createConfig({ logger: new Logger('error') }));

  app.use(async ({ request, url }) => {
    const { method, headers } = request;
    const type = headers.get('Content-Type');

    return Response.json([method, url.pathname, type, headers.get('X-A'), await request.text()]);
  });

  return app;
}

const headers = { 'X-A': 'b' };

test('a request without a body has no type', async () => {
  const api = client(echo());

  expect(await (await api.get('/a', headers)).json()).toEqual(['GET', '/a', null, 'b', '']);
  expect(await (await api.delete('/a')).json()).toEqual(['DELETE', '/a', null, null, '']);
});

test('a body is sent as JSON', async () => {
  const api = client(echo());
  const type = 'application/json';

  expect(await (await api.post('/a', { a: 1 }, headers)).json()).toEqual(['POST', '/a', type, 'b', '{"a":1}']);
  expect(await (await api.put('/a', [])).json()).toEqual(['PUT', '/a', type, null, '[]']);
  expect(await (await api.patch('/a', null)).json()).toEqual(['PATCH', '/a', type, null, 'null']);
});

test('a form is sent as it is', async () => {
  const form = new FormData();

  form.append('a', 'b');

  const [, , type, , body] = (await (await client(echo()).post('/a', form)).json()) as readonly string[];

  expect(type).toStartWith('multipart/form-data; boundary=');
  expect(body).toContain('name="a"');
});

test('any other method has a request, and its body', async () => {
  const api = client(echo());

  expect((await api.request('OPTIONS', '/a')).status).toBe(200);
  expect(await (await api.request('HEAD', '/a')).text()).toBe('');
  expect(await (await api.request('POST', '/a', { body: 1, headers })).json()).toContain('b');
});

test('an answer is checked and typed by its schema', async () => {
  const User = z.object({ name: z.string() });

  expect((await answerOf(Response.json({ data: { name: 'Ada' } }), User)).name).toBe('Ada');
  await expect(answerOf(Response.json({ data: {} }), User)).rejects.toThrow('name');
});

test('an API under test has its own settings and database', async () => {
  const calls = await testClient((config) => new App({ ...config, debug: true }), { name: 'Shop' });

  expect((await calls.get('/ready')).status).toBe(200);
  expect(await (await calls.get('/openapi.json')).json()).toMatchObject({ info: { title: 'Shop' } });
});
