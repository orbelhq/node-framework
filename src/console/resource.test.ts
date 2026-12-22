import { expect, test } from 'bun:test';

import { parseFields } from './fields.ts';
import { namesOf } from './names.ts';
import { register, resourceFiles } from './resource.ts';

const names = namesOf('ProductLine');
const files = resourceFiles(names, parseFields(['name:string', 'price:number', 'code:string']));
const folder = 'src/product-lines';

const version = `import type { Router } from '@orbel/framework';
import { usersRoutes } from './users.ts';

/** Version 1. */
export function v1(router: Router, app: App): void {
  usersRoutes(router);
}

export const other = 1;
`;

test('the params and the model hold the fields', () => {
  const params = String(files.get(`${folder}/params.ts`));

  expect(params).toStartWith("import { z } from 'zod';");
  expect(params).toContain(
    '  name: z.string().min(1).max(255),\n  price: z.number(),\n  code: z.string().min(1).max(255),\n',
  );
  expect(files.get(`${folder}/product-line.ts`)).toContain(
    'const ProductLine = z.object({\n  id: z.int(),\n  name: z.string(),\n  price: z.number(),',
  );
});

test('every name is filled in, in every file', () => {
  const written = [...files].flat().join('\n');

  expect(files.size).toBe(14);
  expect(written).not.toMatch(/\{\{|\}\}|undefined/);
  expect(written).toContain("'/product-lines/{id}'");
});

test('a resource is added after the last import and the last call of a version', () => {
  expect(register(version, names)).toBe(
    version
      .replace("users.ts';\n", "users.ts';\nimport { productLinesRoutes } from './product-lines.ts';\n")
      .replace('  usersRoutes(router);\n', (call) => `${call}  productLinesRoutes(router, app);\n`),
  );
});

test('an import on several lines stays whole', () => {
  const long = version.replace('{ usersRoutes }', '{\n  usersRoutes,\n}');

  expect(register(long, names)).toContain("  usersRoutes,\n} from './users.ts';\nimport { productLinesRoutes }");
});

test.each(['', version.replace('router: Router, ', ''), version.replaceAll('import ', 'export ')])(
  'a version written in another way is left alone',
  (source) => {
    expect(register(source, names)).toBeUndefined();
  },
);
