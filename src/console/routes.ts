/** The routes of a resource and their test, by path: `{{path}}` stands for its name. */
export const routesFiles: Readonly<Record<string, string>> = {
  'routes/v{{version}}/{{path}}.ts': `import type { App, Router } from '@orbel/framework';

import * as {{variable}} from '#{{path}}';

/** The routes of the {{many}}, one line each. */
export function {{variable}}Routes(router: Router, app: App): void {
  const { contracts } = {{variable}};
  const controller = new {{variable}}.{{models}}Controller(new {{variable}}.{{models}}Service(app.storage));

  router.get('/{{path}}', contracts.list, controller.list);
  router.get('/{{path}}/{id}', contracts.show, controller.show);
  router.post('/{{path}}', contracts.create, controller.create);
  router.patch('/{{path}}/{id}', contracts.update, controller.update);
  router.delete('/{{path}}/{id}', contracts.delete, controller.delete);
}
`,
  'tests/feature/{{path}}.test.ts': `import { type Client, client, testConfig } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { api } from '../../routes/api.ts';

const first = { {{samples}} };

/** A client of an API of its own, where one was created. */
async function apiWithOne(): Promise<Client> {
  const calls = client(api(testConfig()));

  await calls.post('/v{{version}}/{{path}}', first);

  return calls;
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
  const calls = await apiWithOne();
  const deleted = await calls.delete('/v{{version}}/{{path}}/1');

  expect([deleted.status, (await calls.get('/v{{version}}/{{path}}/1')).status]).toEqual([204, 404]);
});

test('a wrong field is refused by name', async () => {
  const response = await (await apiWithOne()).post('/v{{version}}/{{path}}', { ...first, {{changed}}: {{wrong}} });

  expect(response.status).toBe(422);
  expect(await response.json()).toHaveProperty('errors.{{changed}}');
});
`,
};
