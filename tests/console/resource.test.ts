import { expect, test } from 'bun:test';

import { mysql } from '../../src/mysql/index.ts';
import { postgres } from '../../src/postgres/index.ts';
import { parseFields } from '../../src/console/fields.ts';
import { namesOf } from '../../src/console/names.ts';
import { migrationOf, register, resourceFiles } from '../../src/console/resource.ts';

const fields = parseFields(['name:string', 'price:number', 'code:string']);
const resource = { names: namesOf('ProductLine'), fields, version: 1 };
const files = resourceFiles(resource);
const folder = 'src/product-lines';

const api = `import {
  App,
  type Config,
} from '@orbel/framework';
import { usersRoutes } from '../src/users/routes.ts';

const v1 = [usersRoutes];

export function api(config: Config): App {
  return new App(config).version(1, ...v1).seeds(seedUsers);
}
`;

test('the params and the model hold the fields', () => {
  const params = String(files.get(`${folder}/product-line.params.ts`));

  expect(params).toStartWith("import { z } from 'zod';");
  expect(params).toContain(
    '  name: z.string().min(1).max(255),\n  price: z.number(),\n  code: z.string().min(1).max(255),\n',
  );
  expect(files.get(`${folder}/product-line.ts`)).toContain(
    'interface ProductLine {\n  readonly id: number;\n  readonly name: string;\n  readonly price: number;',
  );
});

test('a domain is a flat folder, with a file for each role and one test of its routes', () => {
  expect([...files.keys()]).toEqual([
    `${folder}/product-line.routes.ts`,
    `${folder}/product-line.controller.ts`,
    `${folder}/product-line.params.ts`,
    `${folder}/product-line.response.ts`,
    `${folder}/product-line.service.ts`,
    `${folder}/product-line.ts`,
    'tests/feature/product-lines.test.ts',
  ]);
});

test('the table is created in the SQL of the database', () => {
  const timed = { ...resource, fields: parseFields(['name:string', 'sold_at:datetime']) };

  expect(migrationOf(timed, postgres)).toContain(
    `CREATE TABLE product_lines (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "name" VARCHAR(255) NOT NULL,
  "sold_at" TIMESTAMPTZ NOT NULL
);`,
  );
  expect(migrationOf(timed, mysql)).toContain('  `sold_at` DATETIME(3) NOT NULL\n');
});

test('every name is filled in, in every file', () => {
  const written = [...files].flat().join('\n');

  expect(written).not.toMatch(/\{\{|\}\}|undefined/);
  expect(written).toContain("'/product-lines/{id:int}'");
});

const imported = "import { productLinesRoutes } from '../src/product-lines/product-line.routes.ts';\n";

test('a resource is imported after the others, and listed after them in its version', () => {
  const written = api
    .replace("users/routes.ts';\n", `$&${imported}`)
    .replace('[usersRoutes]', '[usersRoutes\n, productLinesRoutes]');

  expect(register(api, resource)).toBe(written);
  expect(String(files.get(`${folder}/product-line.routes.ts`))).toContain(
    'function productLinesRoutes(app: App): RouteList',
  );
});

test('a resource of a version that the API does not have adds the version', () => {
  const written = register(api, { ...resource, version: 2 });

  expect(written).toContain('const v1 = [usersRoutes];\n');
  expect(written).toContain('const v2 = [productLinesRoutes];\n');
  expect(written).toContain('new App(config).version(1, ...v1)\n    .version(2, ...v2).seeds(');
});

test('the longest name is imported within the 120 characters of a line, which Prettier does not break', () => {
  const longest = { ...resource, names: namesOf(`A${'b'.repeat(22)}x`) };
  const widths = register(api, longest)
    .split('\n')
    .map((line) => line.length);

  expect(Math.max(...widths)).toBe(120);
});
