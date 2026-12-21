/** The model, the params and the service of a resource, by path: `{{model}}` stands for its name. */
export const moduleFiles: Readonly<Record<string, string>> = {
  'params.ts': `import { {{inputImports}} } from '@orbel/framework/schema';

/** What a request that creates {{one}} must give. */
export const CreateParams = object({
{{inputs}}
});

/** What a change of {{one}} may give: only the fields sent change. */
export const UpdateParams = CreateParams.partial();

/** How a list of {{many}} is sorted: \`?sort=-id\`. */
export const ListParams = object({
  sort: oneOf('id', '-id').default('id'),
});

export type CreateParams = Infer<typeof CreateParams>;
export type UpdateParams = Infer<typeof UpdateParams>;
export type ListParams = Infer<typeof ListParams>;
`,
  '{{file}}.ts': `/** What is stored of {{one}}. The API shows it as a \`{{model}}Response\`, its public contract. */
export interface {{model}} {
{{types}}
}
`,
  '{{file}}.test.ts': `import { expect, test } from 'bun:test';

import { CreateParams } from './params.ts';
import type { {{model}} } from './{{file}}.ts';

test('what a valid request gives is stored as it is', () => {
  const stored: {{model}} = { {{samples}} };

  expect(CreateParams.check(stored)).toEqual({ value: stored });
});
`,
  'params.test.ts': `import { expect, test } from 'bun:test';

import { CreateParams, ListParams, UpdateParams } from './params.ts';

const first = { {{samples}} };

test('a new resource gives every field', () => {
  expect(CreateParams.check(first)).toEqual({ value: first });
  expect(CreateParams.check({})).toEqual({
    issues: Object.keys(first).map((path) => ({ path, message: 'is required' })),
  });
});

test('a change gives any field', () => {
  expect(UpdateParams.check({ {{change}} })).toEqual({ value: { {{change}} } });
});

test('a list is sorted by id unless it says otherwise', () => {
  expect(ListParams.check({})).toEqual({ value: { sort: 'id' } });
});
`,
  'service.ts': `import type { Database, Page, PageRequest, Row, Table } from '@orbel/framework/database';

import type { CreateParams, ListParams, UpdateParams } from './params.ts';
import type { {{model}} } from './{{file}}.ts';

/**
 * Reads and changes the {{many}}. Every other module goes through it.
 * An unknown id is a \`MissingRowError\`, which the API answers with 404.
 */
export class {{models}}Service {
  readonly #table: Table<{{model}}>;

  constructor(database: Database) {
    this.#table = database.table<{{model}}>('{{table}}');
  }

  list(page: PageRequest, { sort }: ListParams): Page<Row<{{model}}>> {
    return this.#table.list(page, { sort });
  }

  find(id: number): Row<{{model}}> {
    return this.#table.find(id);
  }

  create(params: CreateParams): Row<{{model}}> {
    return this.#table.create(params);
  }

  update(id: number, params: UpdateParams): Row<{{model}}> {
    return this.#table.update(id, params);
  }

  delete(id: number): void {
    this.#table.delete(id);
  }
}
`,
  'service.test.ts': `import { Database } from '@orbel/framework/database';
import { expect, test } from 'bun:test';

import { {{models}}Service } from './service.ts';

const first = { {{samples}} };

function serviceWithTwo(): {{models}}Service {
  const service = new {{models}}Service(new Database(':memory:'));

  service.create(first);
  service.create(first);

  return service;
}

test('one is found, changed and deleted', () => {
  const service = serviceWithTwo();
  const find = (): unknown => service.find(1);

  expect(service.update(1, { {{change}} })).toEqual({ ...first, {{change}}, id: 1 });
  service.delete(1);
  expect(find).toThrow('Nothing in {{table}} has the id 1.');
});

test('the list is sorted', () => {
  const { rows } = serviceWithTwo().list({ number: 1, size: 20 }, { sort: '-id' });

  expect(rows.map(({ id }) => id)).toEqual([2, 1]);
});
`,
};
