/** The files of a resource, by path from the root of the project: `{{model}}` stands for its name. */
export const resourceTemplates: Readonly<Record<string, string>> = {
  'src/{{path}}/routes.ts': `import { type App, pageOf, route, type RouteList } from '@orbel/framework';

import { {{model}}Controller } from './controller.ts';
import { CreateParams, ListParams, UpdateParams } from './params.ts';
import { {{model}}Response } from './response.ts';
import { {{model}}Service } from './service.ts';

/** The routes of the {{many}}: \`routes/api.ts\` lists them in a version. */
export function {{variable}}Routes(app: App): RouteList {
  const {{variable}} = new {{model}}Controller(new {{model}}Service(app.storage));

  return [reads({{variable}}), writes({{variable}})];
}

function reads({{variable}}: {{model}}Controller): RouteList {
  return [
    route
      .get('/{{path}}')
      .summary('List the {{many}}')
      .query(ListParams)
      .returns(pageOf({{model}}Response))
      .handle({{variable}}.list),
    route.get('/{{path}}/{id:int}').summary('Show {{one}}').returns({{model}}Response).handle({{variable}}.show),
  ];
}

function writes({{variable}}: {{model}}Controller): RouteList {
  return [
    route
      .post('/{{path}}')
      .summary('Create {{one}}')
      .body(CreateParams)
      .creates({{model}}Response)
      .handle({{variable}}.create),
    route
      .patch('/{{path}}/{id:int}')
      .summary('Change {{one}}')
      .body(UpdateParams)
      .returns({{model}}Response)
      .handle({{variable}}.update),
    route.delete('/{{path}}/{id:int}').summary('Delete {{one}}').handle({{variable}}.delete),
  ];
}
`,
  'src/{{path}}/controller.ts': `import { type ById, type Context, type Created, created } from '@orbel/framework';
import type { Page, PageRequest } from '@orbel/framework/store';

import type { CreateParams, ListParams, UpdateParams } from './params.ts';
import { {{model}}Response } from './response.ts';
import type { {{model}}Service } from './service.ts';
import type { {{model}} } from './{{file}}.ts';

/** Answers the routes of the {{many}}. An unknown id answers 404 by itself. */
export class {{model}}Controller {
  readonly #service: {{model}}Service;

  constructor(service: {{model}}Service) {
    this.#service = service;
  }

  /** A page of the {{many}}, sorted: \`?sort=-id\`. */
  readonly list = ({
    page,
    query,
  }: Context<{ page: PageRequest; query: ListParams }>): Promise<Page<{{model}}>> =>
    this.#service.list(page, query);

  /** Shows {{one}}. */
  readonly show = ({ params }: Context<{ params: ById }>): Promise<{{model}}> => this.#service.find(params.id);

  /** Creates {{one}}, and answers 201 with its location. */
  readonly create = async ({ body }: Context<{ body: CreateParams }>): Promise<Created<{{model}}>> =>
    created(await this.#service.create(body));

  /** Changes the fields sent, unless \`If-Match\` names another version of it. */
  readonly update = ({
    params,
    body,
    precondition,
  }: Context<{ params: ById; body: UpdateParams }>): Promise<{{model}}> =>
    this.#service.update(params.id, body, precondition({{model}}Response));

  /** Deletes {{one}}, unless \`If-Match\` names another version of it. */
  readonly delete = ({ params, precondition }: Context<{ params: ById }>): Promise<void> =>
    this.#service.delete(params.id, precondition({{model}}Response));
}
`,
  'src/{{path}}/params.ts': `import { z } from 'zod';

/** What a request that creates {{one}} must give. */
export const CreateParams = z.object({
{{inputs}}
});

/** What a change of {{one}} may give: only the fields sent change. */
export const UpdateParams = CreateParams.partial();

/** How a list of {{many}} is sorted: \`?sort=-id\`. */
export const ListParams = z.object({
  sort: z.enum(['id', '-id']).default('id'),
});

export type CreateParams = z.infer<typeof CreateParams>;
export type UpdateParams = z.infer<typeof UpdateParams>;
export type ListParams = z.infer<typeof ListParams>;
`,
  'src/{{path}}/response.ts': `import { z } from 'zod';

/** The JSON of {{one}}. A stored field that is not listed here is never sent. */
export const {{model}}Response = z.object({
  id: z.int(),
{{outputs}}
});
`,
  'src/{{path}}/service.ts': `import type {
  Page,
  PageRequest,
  Precondition,
  Storage,
  Table,
} from '@orbel/framework/store';

import type { CreateParams, ListParams, UpdateParams } from './params.ts';
import { {{model}} } from './{{file}}.ts';

/**
 * Reads and changes the {{many}}. Every other domain goes through it.
 * An unknown id is a \`MissingRowError\`, which the API answers with 404.
 */
export class {{model}}Service {
  readonly #table: Table<{{model}}>;

  constructor(storage: Storage) {
    this.#table = storage.table('{{table}}', {{model}});
  }

  list(page: PageRequest, { sort }: ListParams): Promise<Page<{{model}}>> {
    return this.#table.paginate(page, { sort });
  }

  find(id: number): Promise<{{model}}> {
    return this.#table.find(id);
  }

  create(params: CreateParams): Promise<{{model}}> {
    return this.#table.create(params);
  }

  /** Changes the fields given, once \`check\` accepts what is stored. */
  update(id: number, params: UpdateParams, check?: Precondition<{{model}}>): Promise<{{model}}> {
    return this.#table.update(id, params, check);
  }

  /** Deletes the row, once \`check\` accepts what is stored. */
  delete(id: number, check?: Precondition<{{model}}>): Promise<void> {
    return this.#table.delete(id, check);
  }
}
`,
  'src/{{path}}/{{file}}.ts': `import { z } from 'zod';

/** What is stored of {{one}}. The API shows it as a \`{{model}}Response\`, its public contract. */
export const {{model}} = z.object({
  id: z.int(),
{{outputs}}
});

export type {{model}} = z.infer<typeof {{model}}>;
`,
  'tests/feature/{{path}}.test.ts': `import { type Client, testClient } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { api } from '../../routes/api.ts';

const path = '/v{{version}}/{{path}}';
const first = { {{samples}} };

/** A client of an API of its own, where one was created. */
async function apiWithOne(): Promise<Client> {
  const calls = await testClient(api);

  await calls.post(path, first);

  return calls;
}

test('one is created with its location', async () => {
  const response = await (await apiWithOne()).post(path, first);

  expect([response.status, response.headers.get('Location')]).toEqual([201, \`\${path}/2\`]);
  expect(await response.json()).toEqual({ data: { id: 2, ...first } });
});

test('all are listed with their page', async () => {
  expect(await (await (await apiWithOne()).get(\`\${path}?sort=-id\`)).json()).toEqual({
    data: [{ id: 1, ...first }],
    meta: { page: 1, per_page: 20, total: 1, last_page: 1 },
  });
});

test('a change keeps the fields that were not sent', async () => {
  const response = await (await apiWithOne()).patch(\`\${path}/1\`, { {{change}} });

  expect(await response.json()).toEqual({ data: { id: 1, ...first, {{change}} } });
});

test('a write on a version that the client did not read is refused', async () => {
  const calls = await apiWithOne();
  const tag = String((await calls.get(\`\${path}/1\`)).headers.get('ETag'));

  await calls.patch(\`\${path}/1\`, { {{change}} }, { 'If-Match': tag });

  expect((await calls.delete(\`\${path}/1\`, { 'If-Match': tag })).status).toBe({{late}});
});

test('a deleted one is gone', async () => {
  const calls = await apiWithOne();
  const deleted = await calls.delete(\`\${path}/1\`);

  expect([deleted.status, (await calls.get(\`\${path}/1\`)).status]).toEqual([204, 404]);
});

test('a wrong field is refused by name', async () => {
  const response = await (await apiWithOne()).post(path, { ...first, {{changed}}: {{wrong}} });

  expect(response.status).toBe(422);
  expect(await response.json()).toHaveProperty('errors.{{changed}}');
});
`,
};

/** The migration of a resource, in the SQL of the database of the project. */
export const migrationTemplate = `-- {{migration}}: applied once by orbel migrate, in a transaction.
CREATE TABLE {{table}} (
{{columns}}
);
`;
