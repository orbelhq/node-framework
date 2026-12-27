import { expect, test } from 'bun:test';

import { mysql } from '../../src/mysql/index.ts';
import { postgres } from '../../src/postgres/index.ts';
import { parseFields } from '../../src/console/fields.ts';
import { namesOf } from '../../src/console/names.ts';
import { migrationOf, resourceFiles } from '../../src/console/resource.ts';

const fields = parseFields(['name:string', 'price:number', 'code:string']);
const resource = { names: namesOf('ProductLine'), fields, version: 1 };
const files = resourceFiles(resource);
const folder = 'src/product-lines';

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

test('the entry of a version has its number, but for the first one', () => {
  const entryIn = (version: number): string =>
    String(resourceFiles({ ...resource, version }).get(`${folder}/product-line.routes.ts`));

  expect(entryIn(1)).toContain('export function productLinesRoutes(app: App): RouteList');
  expect(entryIn(2)).toContain('export function productLinesRoutesV2(app: App): RouteList');
});
