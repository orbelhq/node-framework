/** The façade and the interface layer of a resource, by path: `{{model}}` stands for its name. */
export const interfaceFiles: Readonly<Record<string, string>> = {
  'index.ts': `export { {{models}}Controller } from './interface/controller.ts';
export { {{model}}Response } from './interface/response.ts';
export { CreateParams, ListParams, UpdateParams } from './params.ts';
export { {{models}}Service } from './service.ts';
`,
  'index.test.ts': `import { expect, test } from 'bun:test';

import * as facade from './index.ts';

test('the module shows its service, its controller and its contracts only', () => {
  const contracts = ['CreateParams', 'ListParams', 'UpdateParams', '{{model}}Response'];

  expect(Object.keys(facade).sort()).toEqual([...contracts, '{{models}}Controller', '{{models}}Service'].sort());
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
  'interface/controller.ts': `import { type Context, created, type Reply } from '@orbel/framework';
import type { Page, Row } from '@orbel/framework/database';

import type { CreateParams, ListParams, UpdateParams } from '../params.ts';
import type { {{models}}Service } from '../service.ts';
import type { {{model}} } from '../{{file}}.ts';
import { {{model}}Response } from './response.ts';

/** The path of the routes of {{one}}. */
interface {{model}}Path {
  readonly id: number;
}

/**
 * Answers the routes of the {{many}}.
 * An unknown id answers 404 by itself.
 */
export class {{models}}Controller {
  readonly #service: {{models}}Service;

  constructor(service: {{models}}Service) {
    this.#service = service;
  }

  /** A page of the {{many}}, sorted: \`?sort=-id\`. */
  readonly list = ({ page, query }: Context<unknown, ListParams>): Page<Row<{{model}}>> =>
    this.#service.list(page, query);

  /** Shows {{one}}. */
  readonly show = ({ params }: Context<{{model}}Path>): Row<{{model}}> => this.#service.find(params.id);

  /** Creates {{one}}, and answers 201 with its location. */
  readonly create = ({ body, location }: Context<unknown, unknown, CreateParams>): Reply<Row<{{model}}>> => {
    const row = this.#service.create(body);

    return created(location(row.id), row);
  };

  /** Changes the fields sent, unless \`If-Match\` names another version of it. */
  readonly update = (context: Context<{{model}}Path, unknown, UpdateParams>): Row<{{model}}> => {
    this.#checkUnchanged(context);

    return this.#service.update(context.params.id, context.body);
  };

  /** Deletes {{one}}, unless \`If-Match\` names another version of it. */
  readonly delete = (context: Context<{{model}}Path>): void => {
    this.#checkUnchanged(context);
    this.#service.delete(context.params.id);
  };

  #checkUnchanged({ params, checkPrecondition }: Context<{{model}}Path>): void {
    checkPrecondition({{model}}Response, this.#service.find(params.id));
  }
}
`,
  'interface/controller.test.ts': `import { App, createConfig, type Router } from '@orbel/framework';
import { type Client, client } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { CreateParams, UpdateParams } from '../params.ts';
import { {{models}}Service } from '../service.ts';
import { {{models}}Controller } from './controller.ts';
import { {{model}}Response } from './response.ts';

const first = { {{samples}} };

function declare(router: Router, controller: {{models}}Controller): void {
  router.get('/{{path}}/{id}', { returns: {{model}}Response }, controller.show);
  router.post('/{{path}}', { body: CreateParams, returns: {{model}}Response }, controller.create);
  router.patch('/{{path}}/{id}', { body: UpdateParams, returns: {{model}}Response }, controller.update);
  router.delete('/{{path}}/{id}', {}, controller.delete);
}

/** A client of the controller alone, where one was created. */
async function controllerWithOne(): Promise<Client> {
  const app = new App(createConfig({ databasePath: ':memory:' }));

  app.version(1, (router) => {
    declare(router, new {{models}}Controller(new {{models}}Service(app.database)));
  });
  await client(app).post('/v1/{{path}}', first);

  return client(app);
}

test('one is created with its location', async () => {
  const response = await (await controllerWithOne()).post('/v1/{{path}}', first);

  expect([response.status, response.headers.get('Location')]).toEqual([201, '/v1/{{path}}/2']);
  expect(await response.json()).toEqual({ data: { id: 2, ...first } });
});

test('a change keeps the fields that were not sent', async () => {
  const response = await (await controllerWithOne()).patch('/v1/{{path}}/1', { {{change}} });

  expect(await response.json()).toEqual({ data: { id: 1, ...first, {{change}} } });
});

test('a write on a version that the client did not read is refused', async () => {
  const api = await controllerWithOne();
  const tag = String((await api.get('/v1/{{path}}/1')).headers.get('ETag'));
  const changed = await api.patch('/v1/{{path}}/1', { {{change}} }, { 'If-Match': tag });
  const late = await api.delete('/v1/{{path}}/1', { 'If-Match': tag });

  expect([changed.status, late.status]).toEqual([200, 412]);
});
`,
};
