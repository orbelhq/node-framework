/** The façade and the interface layer of a resource, by path: `{{model}}` stands for its name. */
export const interfaceFiles: Readonly<Record<string, string>> = {
  'index.ts': `export { {{models}}Service } from './application/service.ts';
export { {{variable}}Routes } from './interface/routes.ts';
`,
  'index.test.ts': `import { expect, test } from 'bun:test';

import * as facade from '../../../src/{{path}}/index.ts';

test('the module shows its service and its routes only', () => {
  expect(Object.keys(facade).sort()).toEqual(['{{models}}Service', '{{variable}}Routes']);
});
`,
  'interface/response.ts': `import { z } from 'zod';

/** The JSON of {{one}}. A stored field that is not listed here is never sent. */
export const {{model}}Response = z.object({
  id: z.int(),
{{outputs}}
});
`,
  'interface/response.test.ts': `import { expect, test } from 'bun:test';

import * as response from '../../../../src/{{path}}/interface/response.ts';

const shown = { id: 1, {{samples}} };

test('a field that is not in the contract is never sent', () => {
  const stored = { ...shown, secret: 'hidden' };

  expect(response.{{model}}Response.parse(stored)).toEqual(shown);
});
`,
  'interface/routes.ts': `import { type App, pageOf, type Router } from '@orbel/framework';

import { CreateParams, ListParams, UpdateParams } from '../application/params.ts';
import { {{models}}Service } from '../application/service.ts';
import { {{models}}Controller } from './controller.ts';
import { {{model}}Response } from './response.ts';

/** Declares the routes of the {{many}}: \`routes/api.ts\` lists them in a version. */
export function {{variable}}Routes(router: Router, app: App): void {
  const controller = new {{models}}Controller(new {{models}}Service(app.storage));

  declareReads(router, controller);
  declareWrites(router, controller);
}

function declareReads(router: Router, controller: {{models}}Controller): void {
  router
    .get('/{{path}}')
    .summary('List the {{many}}')
    .query(ListParams)
    .returns(pageOf({{model}}Response))
    .handle(controller.list);
  router.get('/{{path}}/{id}').summary('Show {{one}}').returns({{model}}Response).handle(controller.show);
}

function declareWrites(router: Router, controller: {{models}}Controller): void {
  router
    .post('/{{path}}')
    .summary('Create {{one}}')
    .body(CreateParams)
    .returns({{model}}Response)
    .handle(controller.create);
  router
    .patch('/{{path}}/{id}')
    .summary('Change {{one}}')
    .body(UpdateParams)
    .returns({{model}}Response)
    .handle(controller.update);
  router.delete('/{{path}}/{id}').summary('Delete {{one}}').handle(controller.delete);
}
`,
  'interface/routes.test.ts': `import { App } from '@orbel/framework';
import { testConfig } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { {{variable}}Routes } from '../../../../src/{{path}}/interface/routes.ts';

test('every route says what it does, for the documentation', () => {
  const app = new App(testConfig());

  app.version(1, {{variable}}Routes);

  expect(app.routes.map(({ method, path, contract }) => [method, path, contract.summary])).toEqual([
    ['GET', '/v1/{{path}}', 'List the {{many}}'],
    ['GET', '/v1/{{path}}/{id}', 'Show {{one}}'],
    ['POST', '/v1/{{path}}', 'Create {{one}}'],
    ['PATCH', '/v1/{{path}}/{id}', 'Change {{one}}'],
    ['DELETE', '/v1/{{path}}/{id}', 'Delete {{one}}'],
  ]);
});
`,
  'interface/controller.ts': `import { type Context, created, type Reply } from '@orbel/framework';
import type { Page } from '@orbel/framework/store';

import type { CreateParams, ListParams, UpdateParams } from '../application/params.ts';
import type { {{models}}Service } from '../application/service.ts';
import type { {{model}} } from '../domain/{{file}}.ts';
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
  readonly list = ({ page, query }: Context<unknown, ListParams>): Promise<Page<{{model}}>> =>
    this.#service.list(page, query);

  /** Shows {{one}}. */
  readonly show = ({ params }: Context<{{model}}Path>): Promise<{{model}}> => this.#service.find(params.id);

  /** Creates {{one}}, and answers 201 with its location. */
  readonly create = async ({
    body,
    location,
  }: Context<unknown, unknown, CreateParams>): Promise<Reply<{{model}}>> => {
    const row = await this.#service.create(body);

    return created(location(row.id), row);
  };

  /** Changes the fields sent, unless \`If-Match\` names another version of it. */
  readonly update = async (context: Context<{{model}}Path, unknown, UpdateParams>): Promise<{{model}}> => {
    await this.#checkUnchanged(context);

    return this.#service.update(context.params.id, context.body);
  };

  /** Deletes {{one}}, unless \`If-Match\` names another version of it. */
  readonly delete = async (context: Context<{{model}}Path>): Promise<void> => {
    await this.#checkUnchanged(context);
    await this.#service.delete(context.params.id);
  };

  async #checkUnchanged({ params, checkPrecondition }: Context<{{model}}Path>): Promise<void> {
    checkPrecondition({{model}}Response, await this.#service.find(params.id));
  }
}
`,
  'interface/controller.test.ts': `import { App, type Router } from '@orbel/framework';
import { type Client, client, testConfig } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { CreateParams, UpdateParams } from '../../../../src/{{path}}/application/params.ts';
import * as application from '../../../../src/{{path}}/application/service.ts';
import * as controllers from '../../../../src/{{path}}/interface/controller.ts';
import { {{model}}Response } from '../../../../src/{{path}}/interface/response.ts';

const first = { {{samples}} };

function declare(router: Router, controller: controllers.{{models}}Controller): void {
  router.get('/{{path}}/{id}').returns({{model}}Response).handle(controller.show);
  router.post('/{{path}}').body(CreateParams).returns({{model}}Response).handle(controller.create);
  router.patch('/{{path}}/{id}').body(UpdateParams).returns({{model}}Response).handle(controller.update);
  router.delete('/{{path}}/{id}').handle(controller.delete);
}

/** A client of the controller alone, where one was created. */
async function controllerWithOne(): Promise<Client> {
  const app = new App(testConfig());

  app.version(1, (router) => {
    declare(router, new controllers.{{models}}Controller(new application.{{models}}Service(app.storage)));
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
