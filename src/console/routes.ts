/** The routes of a resource, a function in the file of its version: `{{model}}` stands for its name. */
export const routesFunction = `
/** The routes of the {{many}}, one line each. */
function {{variable}}Routes(router: Router, app: App): void {
  const { contracts } = {{variable}};
  const controller = new {{variable}}.{{models}}Controller(new {{variable}}.{{models}}Service(app.storage));

  router.get('/{{path}}', contracts.list, controller.list);
  router.get('/{{path}}/{id}', contracts.show, controller.show);
  router.post('/{{path}}', contracts.create, controller.create);
  router.patch('/{{path}}/{id}', contracts.update, controller.update);
  router.delete('/{{path}}/{id}', contracts.delete, controller.delete);
}
`;

/** The test of these routes, by path. */
export const routesFiles: Readonly<Record<string, string>> = {
  'routes/{{path}}.test.ts': `import { App } from '@orbel/framework';
import { type Client, client, testConfig } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { v{{version}} } from './v{{version}}.ts';

const first = { {{samples}} };

/** A client of an API of its own, where one was created. */
async function apiWithOne(): Promise<Client> {
  const app = new App(testConfig());

  app.version({{version}}, v{{version}});
  await client(app).post('/v{{version}}/{{path}}', first);

  return client(app);
}

test('all are listed with their page', async () => {
  expect(await (await (await apiWithOne()).get('/v{{version}}/{{path}}?sort=-id')).json()).toEqual({
    data: [{ id: 1, ...first }],
    meta: { page: 1, per_page: 20, total: 1, last_page: 1 },
  });
});

test('one is changed', async () => {
  expect((await (await apiWithOne()).patch('/v{{version}}/{{path}}/1', { {{change}} })).status).toBe(200);
});

test('a deleted one is gone', async () => {
  const api = await apiWithOne();

  const deleted = await api.delete('/v{{version}}/{{path}}/1');

  expect([deleted.status, (await api.get('/v{{version}}/{{path}}/1')).status]).toEqual([204, 404]);
});

test('a wrong field is refused by name', async () => {
  const response = await (await apiWithOne()).post('/v{{version}}/{{path}}', { ...first, {{changed}}: {{wrong}} });

  expect(response.status).toBe(422);
  expect(await response.json()).toHaveProperty('errors.{{changed}}');
});
`,
};
