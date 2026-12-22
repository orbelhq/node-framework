import { expect, test } from 'bun:test';

import { parseFields } from '../../src/console/fields.ts';
import { namesOf } from '../../src/console/names.ts';
import { register, resourceFiles } from '../../src/console/resource.ts';

const fields = parseFields(['name:string', 'price:number', 'code:string']);
const resource = { names: namesOf('ProductLine'), fields, version: 1 };
const files = resourceFiles(resource);
const folder = 'src/product-lines';

const api = `import {
  App,
  type Config,
} from '@orbel/framework';
import { usersRoutes } from '#users';

const v1 = [usersRoutes];

export function api(config: Config): App {
  const app = new App(config);

  app.version(1, ...v1);

  return app;
}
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

  expect(files.size).toBe(17);
  expect(written).not.toMatch(/\{\{|\}\}|undefined/);
  expect(written).toContain("'/product-lines/{id}'");
});

test('a resource is imported after the others, and listed after them in its version', () => {
  const written = api
    .replace("'#users';\n", "'#users';\nimport { productLinesRoutes } from '#product-lines';\n")
    .replace('[usersRoutes]', '[usersRoutes\n, productLinesRoutes]');

  expect(register(api, resource)).toBe(written);
  expect(files.get(`${folder}/interface/routes.ts`)).toContain(
    'export function productLinesRoutes(router: Router, app: App)',
  );
});

test('a resource of a version that the API does not have adds the version', () => {
  const written = register(api, { ...resource, version: 2 });

  expect(written).toContain('const v1 = [usersRoutes];\n');
  expect(written).toContain('const v2 = [productLinesRoutes];\n');
  expect(written).toContain('app.version(1, ...v1);\n  app.version(2, ...v2);\n');
});
