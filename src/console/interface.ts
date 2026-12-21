/** The façade and the interface layer of a resource, by path: `{{model}}` stands for its name. */
export const interfaceFiles: Readonly<Record<string, string>> = {
  'index.ts': `export { {{models}}Service } from './application/service.ts';
export { {{variable}}Routes } from './interface/routes.ts';
`,
  'index.test.ts': `import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the module shows its service and its routes only', () => {
  expect(Object.keys(facade).sort()).toEqual(['{{models}}Service', '{{variable}}Routes']);
});
`,
  'interface/response.ts': `import { {{outputImports}} } from '@orbel/framework/schema';

/** The JSON of {{one}}. A stored field that is not listed here is never sent. */
export const {{model}}Response = object({
  id: integer(),
{{outputs}}
});
`,
  'interface/response.test.ts': `import { expect, test } from 'bun:test';

import { {{model}}Response } from './response.ts';

test('a field that is not in the contract is never sent', () => {
  const shown = { id: 1, {{samples}} };
  const stored = { ...shown, secret: 'hidden' };

  expect({{model}}Response.shape(stored)).toEqual(shown);
});
`,
  'interface/routes.ts': `import { created, pageOf, type Router } from '@orbel/framework';

import type { {{models}}Service } from '../application/service.ts';
import { CreateParams, ListParams, UpdateParams } from '../application/{{file}}.ts';
import { {{model}}Response } from './response.ts';

/** The routes of the {{many}}. */
export function {{variable}}Routes(router: Router, {{variable}}: {{models}}Service): void {
  listRoute(router, {{variable}});
  showRoute(router, {{variable}});
  createRoute(router, {{variable}});
  updateRoute(router, {{variable}});
  deleteRoute(router, {{variable}});
}

function listRoute(router: Router, {{variable}}: {{models}}Service): void {
  router.get(
    '/{{path}}',
    { summary: 'List the {{many}}', query: ListParams, returns: pageOf({{model}}Response) },
    ({ page, query }) => {{variable}}.list(page, query),
  );
}

function showRoute(router: Router, {{variable}}: {{models}}Service): void {
  router.get('/{{path}}/{id}', { summary: 'Show {{one}}', returns: {{model}}Response }, ({ params }) =>
    {{variable}}.find(params.id),
  );
}

function createRoute(router: Router, {{variable}}: {{models}}Service): void {
  router.post(
    '/{{path}}',
    { summary: 'Create {{one}}', body: CreateParams, returns: {{model}}Response },
    ({ body, location }) => {
      const row = {{variable}}.create(body);

      return created(location(row.id), row);
    },
  );
}

// A write with If-Match changes only the version that the client read.
function updateRoute(router: Router, {{variable}}: {{models}}Service): void {
  router.patch(
    '/{{path}}/{id}',
    { summary: 'Change {{one}}', body: UpdateParams, returns: {{model}}Response },
    ({ params, body, checkPrecondition }) => {
      checkPrecondition({{model}}Response, {{variable}}.find(params.id));

      return {{variable}}.update(params.id, body);
    },
  );
}

function deleteRoute(router: Router, {{variable}}: {{models}}Service): void {
  router.delete('/{{path}}/{id}', { summary: 'Delete {{one}}' }, ({ params, checkPrecondition }) => {
    checkPrecondition({{model}}Response, {{variable}}.find(params.id));
    {{variable}}.delete(params.id);
  });
}
`,
  'interface/routes.test.ts': `import { App, createConfig } from '@orbel/framework';
import { type Client, client } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { {{models}}Service } from '../application/service.ts';
import { {{variable}}Routes } from './routes.ts';

const first = { {{samples}} };

/** A client of an API of its own, where one was created. */
async function apiWithOne(): Promise<Client> {
  const app = new App(createConfig({ databasePath: ':memory:' }));

  app.version(1, (router) => {
    {{variable}}Routes(router, new {{models}}Service(app.database));
  });

  await client(app).post('/v1/{{path}}', first);

  return client(app);
}

test('one is created with its location', async () => {
  const response = await (await apiWithOne()).post('/v1/{{path}}', first);

  expect([response.status, response.headers.get('Location')]).toEqual([201, '/v1/{{path}}/2']);
  expect(await response.json()).toEqual({ data: { id: 2, ...first } });
});

test('all are listed with their page', async () => {
  expect(await (await (await apiWithOne()).get('/v1/{{path}}?sort=-id')).json()).toEqual({
    data: [{ id: 1, ...first }],
    meta: { page: 1, per_page: 20, total: 1, last_page: 1 },
  });
});

test('a change keeps the fields that were not sent', async () => {
  const response = await (await apiWithOne()).patch('/v1/{{path}}/1', { {{change}} });

  expect(await response.json()).toEqual({ data: { id: 1, ...first, {{change}} } });
});

test('a deleted one is gone', async () => {
  const api = await apiWithOne();

  expect([(await api.delete('/v1/{{path}}/1')).status, (await api.get('/v1/{{path}}/1')).status]).toEqual([204, 404]);
});

test('a write on a version that the client did not read is refused', async () => {
  const api = await apiWithOne();
  const tag = String((await api.get('/v1/{{path}}/1')).headers.get('ETag'));
  const changed = await api.patch('/v1/{{path}}/1', { {{change}} }, { 'If-Match': tag });
  const late = await api.delete('/v1/{{path}}/1', { 'If-Match': tag });

  expect([changed.status, late.status]).toEqual([200, 412]);
});

test('a missing field is refused by name', async () => {
  const response = await (await apiWithOne()).post('/v1/{{path}}', {});

  expect(response.status).toBe(422);
  expect(await response.json()).toHaveProperty('errors.{{firstField}}', ['The {{firstField}} field is required.']);
});
`,
};
