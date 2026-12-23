import { expect, test } from 'bun:test';

import { App } from '../../src/http/app.ts';
import { route } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';

test('a route without a version answers at its own path', async () => {
  const app = new App(testConfig()).routes(() => [route.post('/webhooks/stripe').handle(() => undefined)]);

  expect((await client(app).post('/webhooks/stripe', {})).status).toBe(204);
  expect(app.endpoints.map(({ path }) => path)).toEqual(['/webhooks/stripe']);
});
