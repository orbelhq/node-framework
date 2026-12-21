/** The routes of a resource, by path: `{{model}}` stands for its name. */
export const routesFiles: Readonly<Record<string, string>> = {
  'src/routes/{{path}}.ts': `import { pageOf, type Router } from '@orbel/framework';
import type { Database } from '@orbel/framework/database';

import {
  CreateParams,
  ListParams,
  {{model}}Response,
  {{models}}Handler,
  {{models}}Service,
  UpdateParams,
} from '#modules/{{path}}';

/**
 * The routes of the {{many}}.
 * A contract validates the input, types the handler and documents the route.
 */
export function {{variable}}Routes(router: Router, database: Database): void {
  const handler = new {{models}}Handler(new {{models}}Service(database));

  readRoutes(router, handler);
  createRoute(router, handler);
  changeRoutes(router, handler);
}

function readRoutes(router: Router, handler: {{models}}Handler): void {
  router.get(
    '/{{path}}',
    { summary: 'List the {{many}}', query: ListParams, returns: pageOf({{model}}Response) },
    handler.list,
  );
  router.get(
    '/{{path}}/{id}',
    { summary: 'Show {{one}}', returns: {{model}}Response },
    handler.show,
  );
}

function createRoute(router: Router, handler: {{models}}Handler): void {
  router.post(
    '/{{path}}',
    { summary: 'Create {{one}}', body: CreateParams, returns: {{model}}Response },
    handler.create,
  );
}

function changeRoutes(router: Router, handler: {{models}}Handler): void {
  router.patch(
    '/{{path}}/{id}',
    { summary: 'Change {{one}}', body: UpdateParams, returns: {{model}}Response },
    handler.update,
  );
  router.delete(
    '/{{path}}/{id}',
    { summary: 'Delete {{one}}' },
    handler.delete,
  );
}
`,
  'src/routes/{{path}}.test.ts': `import { App, createConfig } from '@orbel/framework';
import { type Client, client } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { {{variable}}Routes } from './{{path}}.ts';

const first = { {{samples}} };

/** A client of an API of its own, where one was created. */
async function apiWithOne(): Promise<Client> {
  const app = new App(createConfig({ databasePath: ':memory:' }));

  app.version(1, (router) => {
    {{variable}}Routes(router, app.database);
  });
  await client(app).post('/v1/{{path}}', first);

  return client(app);
}

test('all are listed with their page', async () => {
  expect(await (await (await apiWithOne()).get('/v1/{{path}}?sort=-id')).json()).toEqual({
    data: [{ id: 1, ...first }],
    meta: { page: 1, per_page: 20, total: 1, last_page: 1 },
  });
});

test('one is changed', async () => {
  expect((await (await apiWithOne()).patch('/v1/{{path}}/1', { {{change}} })).status).toBe(200);
});

test('a deleted one is gone', async () => {
  const api = await apiWithOne();

  expect([(await api.delete('/v1/{{path}}/1')).status, (await api.get('/v1/{{path}}/1')).status]).toEqual([204, 404]);
});

test('a missing field is refused by name', async () => {
  const response = await (await apiWithOne()).post('/v1/{{path}}', {});

  expect(response.status).toBe(422);
  expect(await response.json()).toHaveProperty('errors.{{firstField}}', ['The {{firstField}} field is required.']);
});
`,
};
