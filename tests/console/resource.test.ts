import { expect, test } from 'bun:test';

import { parseFields } from '../../src/console/fields.ts';
import { namesOf } from '../../src/console/names.ts';
import { register, resourceFiles, versionCodeOf } from '../../src/console/resource.ts';

const fields = parseFields(['name:string', 'price:number', 'code:string']);
const resource = { names: namesOf('ProductLine'), fields, version: 1 };
const code = versionCodeOf(resource);
const files = resourceFiles(resource);
const folder = 'src/product-lines';

const version = `import type { Router } from '@orbel/framework';
import * as users from '#users';

/** Version 1. */
export function v1(router: Router, app: App): void {
  usersRoutes(router);
}

export const other = 1;
`;

test('the params and the model hold the fields', () => {
  const params = String(files.get(`${folder}/application/params.ts`));

  expect(params).toStartWith("import { z } from 'zod';");
  expect(params).toContain(
    '  name: z.string().min(1).max(255),\n  price: z.number(),\n  code: z.string().min(1).max(255),\n',
  );
  expect(files.get(`${folder}/domain/product-line.ts`)).toContain(
    'const ProductLine = z.object({\n  id: z.int(),\n  name: z.string(),\n  price: z.number(),',
  );
});

test('each file of the module has its test at the same path of tests/unit', () => {
  const written = [...files.keys()];
  const sources = written.filter((path) => path.startsWith('src/'));
  const tests = sources.map((path) => path.replace(/^src/, 'tests/unit').replace(/ts$/, 'test.ts'));

  expect(written.filter((path) => path.startsWith('tests/unit/')).sort()).toEqual(tests.sort());
  expect(files.get('tests/unit/product-lines/domain/product-line.test.ts')).toContain(
    "from '../../../../src/product-lines/domain/product-line.ts';",
  );
});

test('every name is filled in, in every file', () => {
  const written = [...files].flat().join('\n');

  expect(files.size).toBe(18);
  expect(written).not.toMatch(/\{\{|\}\}|undefined/);
  expect(written).toContain("'/product-lines/{id}'");
});

test('a resource is added after the last import and after the last call of a version', () => {
  const written = version
    .replace("'#users';\n", "'#users';\nimport { productLinesRoutes } from './v1/product-lines.ts';\n")
    .replace('  usersRoutes(router);\n', (call) => `${call}  productLinesRoutes(router, app);\n`);

  expect(register(version, code)).toBe(written);
  expect(files.get('routes/v1/product-lines.ts')).toContain(
    'export function productLinesRoutes(router: Router, app: App)',
  );
});

test('an import on several lines stays whole', () => {
  const long = version.replace('import type { Router }', 'import {\n  App,\n  type Router,\n}');

  expect(register(long, code)).toStartWith("import {\n  App,\n  type Router,\n} from '@orbel/framework';\n");
});

test.each(['', version.replace('router: Router, ', ''), version.replaceAll('import ', 'export ')])(
  'a version written in another way is left alone',
  (source) => {
    expect(register(source, code)).toBeUndefined();
  },
);
