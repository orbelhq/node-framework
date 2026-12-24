/** The files of a resource, by path from the root of the project: `{{model}}` stands for its name. */
export const resourceTemplates: Readonly<Record<string, string>> = {
  'src/{{path}}/{{file}}.routes.ts': `import { type App, pageOf, route, type RouteList } from '@orbel/framework';

import { {{model}}Controller } from './{{file}}.controller.ts';
import { Create{{model}}Params, List{{models}}Params, Update{{model}}Params } from './{{file}}.params.ts';
import { {{model}}Response } from './{{file}}.response.ts';
import { {{model}}Service } from './{{file}}.service.ts';

/** The routes of the {{many}}: \`bootstrap/routes.ts\` lists them in a version. */
export function {{variable}}Routes(app: App): RouteList {
  const {{variable}} = new {{model}}Controller(new {{model}}Service(app.storage));

  return [
    route
      .get('/{{path}}')
      .summary('List the {{many}}')
      .query(List{{models}}Params)
      .returns(pageOf({{model}}Response))
      .handle({{variable}}.list),
    route.get('/{{path}}/{id:int}').summary('Show {{one}}').returns({{model}}Response).handle({{variable}}.show),
    route
      .post('/{{path}}')
      .summary('Create {{one}}')
      .body(Create{{model}}Params)
      .creates({{model}}Response)
      .handle({{variable}}.create),
    route
      .patch('/{{path}}/{id:int}')
      .summary('Change {{one}}')
      .body(Update{{model}}Params)
      .returns({{model}}Response)
      .precondition()
      .handle({{variable}}.update),
    route.delete('/{{path}}/{id:int}').summary('Delete {{one}}').precondition().handle({{variable}}.delete),
  ];
}
`,
  'src/{{path}}/{{file}}.controller.ts': `import {
  type ById,
  type Context,
  type Created,
  created,
  type Precondition,
} from '@orbel/framework';
import type { Page, PageRequest } from '@orbel/framework/data';

import type { Create{{model}}Params, List{{models}}Params, Update{{model}}Params } from './{{file}}.params.ts';
import { {{model}}Response } from './{{file}}.response.ts';
import type { {{model}}Service } from './{{file}}.service.ts';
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
  }: Context<{ page: PageRequest; query: List{{models}}Params }>): Promise<Page<{{model}}>> =>
    this.#service.list(page, query);

  /** Shows {{one}}. */
  readonly show = ({ params }: Context<{ params: ById }>): Promise<{{model}}> => this.#service.find(params.id);

  /** Creates {{one}}, and answers 201 with its location. */
  readonly create = async ({ body }: Context<{ body: Create{{model}}Params }>): Promise<Created<{{model}}>> =>
    created(await this.#service.create(body));

  /** Changes the fields sent, unless \`If-Match\` names another version of it. */
  readonly update = ({
    params,
    body,
    precondition,
  }: Context<{ params: ById; body: Update{{model}}Params; precondition: Precondition }>): Promise<{{model}}> =>
    this.#service.update(params.id, body, precondition.on({{model}}Response));

  /** Deletes {{one}}, unless \`If-Match\` names another version of it. */
  readonly delete = ({ params, precondition }: Context<{ params: ById; precondition: Precondition }>): Promise<void> =>
    this.#service.delete(params.id, precondition.on({{model}}Response));
}
`,
  'src/{{path}}/{{file}}.params.ts': `import { z } from 'zod';

/** What a request that creates {{one}} must give. */
export const Create{{model}}Params = z.object({
{{inputs}}
});

/** What a change of {{one}} may give: only the fields sent change. */
export const Update{{model}}Params = Create{{model}}Params.partial();

/** How a list of {{many}} is sorted: \`?sort=-id\`. */
export const List{{models}}Params = z.object({
  sort: z.enum(['id', '-id']).default('id'),
});

export type Create{{model}}Params = z.infer<typeof Create{{model}}Params>;
export type Update{{model}}Params = z.infer<typeof Update{{model}}Params>;
export type List{{models}}Params = z.infer<typeof List{{models}}Params>;
`,
  'src/{{path}}/{{file}}.response.ts': `import { z } from 'zod';

/** The JSON of {{one}}. A stored field that is not listed here is never sent. */
export const {{model}}Response = z.object({
  id: z.int(),
{{outputs}}
});
`,
  'src/{{path}}/{{file}}.service.ts': `import type {
  Check,
  Page,
  PageRequest,
  Storage,
  Table,
} from '@orbel/framework/data';

import type { Create{{model}}Params, List{{models}}Params, Update{{model}}Params } from './{{file}}.params.ts';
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

  list(page: PageRequest, { sort }: List{{models}}Params): Promise<Page<{{model}}>> {
    return this.#table.paginate(page, { sort });
  }

  find(id: number): Promise<{{model}}> {
    return this.#table.find(id);
  }

  create(params: Create{{model}}Params): Promise<{{model}}> {
    return this.#table.create(params);
  }

  /** Changes the fields given, once \`check\` accepts what is stored. */
  update(id: number, params: Update{{model}}Params, check?: Check<{{model}}>): Promise<{{model}}> {
    return this.#table.update(id, params, check);
  }

  /** Deletes the row, once \`check\` accepts what is stored. */
  delete(id: number, check?: Check<{{model}}>): Promise<void> {
    return this.#table.delete(id, check);
  }
}
`,
  'src/{{path}}/{{file}}.ts': `import { z } from 'zod';

/**
 * What is stored of {{one}}.
 * The API shows it as a \`{{model}}Response\`, its public contract.
 */
export const {{model}} = z.object({
  id: z.int(),
{{outputs}}
});

export type {{model}} = z.infer<typeof {{model}}>;
`,
  'tests/feature/{{path}}.test.ts': `import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type Client, testClient } from '@orbel/framework/testing';

import { api } from '../../bootstrap/routes.ts';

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

  assert.deepEqual([response.status, response.headers.get('Location')], [201, \`\${path}/2\`]);
  assert.deepEqual(await response.json(), { data: { id: 2, ...first } });
});

test('all are listed with their page', async () => {
  const response = await (await apiWithOne()).get(\`\${path}?sort=-id\`);

  assert.deepEqual(await response.json(), {
    data: [{ id: 1, ...first }],
    meta: { page: 1, per_page: 20, total: 1, last_page: 1 },
  });
});

test('a change keeps the fields that were not sent', async () => {
  const response = await (await apiWithOne()).patch(\`\${path}/1\`, { {{change}} });

  assert.deepEqual(await response.json(), { data: { id: 1, ...first, {{change}} } });
});

test('a write on a version that the client did not read is refused', async () => {
  const calls = await apiWithOne();
  const tag = String((await calls.get(\`\${path}/1\`)).headers.get('ETag'));

  await calls.patch(\`\${path}/1\`, { {{change}} }, { 'If-Match': tag });

  assert.equal((await calls.delete(\`\${path}/1\`, { 'If-Match': tag })).status, {{late}});
});

test('a deleted one is gone', async () => {
  const calls = await apiWithOne();
  const deleted = await calls.delete(\`\${path}/1\`);

  assert.deepEqual([deleted.status, (await calls.get(\`\${path}/1\`)).status], [204, 404]);
});

test('a wrong field is refused by name', async () => {
  const response = await (await apiWithOne()).post(path, { ...first, {{changed}}: {{wrong}} });
  const { errors } = (await response.json()) as { errors: object };

  assert.deepEqual([response.status, Object.keys(errors)], [422, ['{{changed}}']]);
});
`,
};

/** The migration of a resource, in the SQL of the database of the project. */
export const migrationTemplate = `-- {{migration}}: applied once by orbel migrate, in a transaction.
CREATE TABLE {{table}} (
{{columns}}
);
`;

/** A seed: `{{name}}` stands for its rows, `{{model}}` for the end of the name of its function. */
export const seedTemplate = `import type { Seeder } from '@orbel/framework/data';

/**
 * Adds rows of {{name}}.
 * Give their number, and create each one with the service of its domain, which checks it.
 */
export default async function seed{{model}}(seeder: Seeder): Promise<void> {
  await seeder.add('{{name}}', 0, (fake, number) => Promise.resolve([fake.name(), number]));
}
`;
