import { expect, test } from 'bun:test';
import { z } from 'zod';

import { App } from '../../src/http/app.ts';
import { route } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';

test('a route without a version answers at its own path', async () => {
  const app = new App(testConfig()).routes(() => [route.post('/webhooks/stripe').handle(() => undefined)]);

  expect((await client(app).post('/webhooks/stripe', {})).status).toBe(204);
  expect(app.endpoints.map(({ path }) => path)).toEqual(['/webhooks/stripe']);
});

const nothing = (): undefined => undefined;
const patched = new App(testConfig()).routes(() => [
  route
    .patch('/users')
    .body(z.object({ name: z.string() }))
    .handle(nothing),
  route
    .patch('/photo')
    .body(z.object({ photo: z.file() }))
    .handle(nothing),
  route.patch('/seen').handle(nothing),
  route.get('/hosts').handle(nothing),
]);

test.each([
  ['/users', 'application/json'],
  ['/photo', 'multipart/form-data'],
  ['/seen', null],
  ['/hosts', null],
])('OPTIONS on %s names the type that a PATCH takes: %s', async (path, type) => {
  const { headers } = await client(patched).request('OPTIONS', path);

  expect(headers.get('Accept-Patch')).toBe(type);
});
