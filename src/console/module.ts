/** The model, the params and the service of a resource, by path: `{{model}}` stands for its name. */
export const moduleFiles: Readonly<Record<string, string>> = {
  'params.ts': `import { z } from 'zod';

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
  '{{file}}.ts': `import { z } from 'zod';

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
  '{{file}}.test.ts': `import { expect, test } from 'bun:test';

import { CreateParams } from './params.ts';
import { {{model}} } from './{{file}}.ts';

const first = { {{samples}} };

test('what a valid request gives is stored as it is', () => {
  const sent = CreateParams.parse(first);

  expect({{model}}.parse({ id: 1, ...sent })).toEqual({ id: 1, ...first });
});
`,
  'params.test.ts': `import { expect, test } from 'bun:test';

import { CreateParams, ListParams, UpdateParams } from './params.ts';

const first = { {{samples}} };

test('a new resource gives every required field', () => {
  const { error } = CreateParams.safeParse({});

  expect(CreateParams.parse(first)).toEqual(first);
  expect((error?.issues ?? []).map(({ path }) => path.join('.'))).toEqual([{{required}}]);
});

test('a change gives any field', () => {
  expect(UpdateParams.parse({ {{change}} })).toEqual({ {{change}} });
});

test('a list is sorted by id unless it says otherwise', () => {
  expect(ListParams.parse({})).toEqual({ sort: 'id' });
});
`,
  'service.ts': `import type { Page, PageRequest, Storage, Table } from '@orbel/framework/store';

import type { CreateParams, ListParams, UpdateParams } from './params.ts';
import { {{model}} } from './{{file}}.ts';

/**
 * Reads and changes the {{many}}. Every other module goes through it.
 * An unknown id is a \`MissingRowError\`, which the API answers with 404.
 */
export class {{models}}Service {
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

  update(id: number, params: UpdateParams): Promise<{{model}}> {
    return this.#table.update(id, params);
  }

  delete(id: number): Promise<void> {
    return this.#table.delete(id);
  }
}
`,
  'service.test.ts': `import { JsonTables, Storage } from '@orbel/framework/store';
import { testConfig } from '@orbel/framework/testing';
import { expect, test } from 'bun:test';

import { {{models}}Service } from './service.ts';

const first = { {{samples}} };

async function serviceWithTwo(): Promise<{{models}}Service> {
  const service = new {{models}}Service(new Storage(new JsonTables(testConfig().storagePath)));

  await service.create(first);
  await service.create(first);

  return service;
}

test('one is found, changed and deleted', async () => {
  const service = await serviceWithTwo();

  expect(await service.update(1, { {{change}} })).toEqual({ ...first, {{change}}, id: 1 });
  await service.delete(1);
  await expect(service.find(1)).rejects.toThrow('Nothing in {{table}} has the id 1.');
});

test('the list is sorted', async () => {
  const { rows } = await (await serviceWithTwo()).list({ number: 1, size: 20 }, { sort: '-id' });

  expect(rows.map(({ id }) => id)).toEqual([2, 1]);
});
`,
};
