import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { runLine } from '../../src/console/console.ts';
import { makeCommands } from '../../src/console/make.ts';

const words = ['make', 'resource', 'Product', 'name:string'];
const version = "import { a } from 'a';\nexport function v1(router: Router, app: App): void {\n  a();\n}\n";

// No command of this file needs the API.
const build = (): never => {
  throw new Error('not built');
};

/** A project with this version 1, and with the tools of this repository when it was installed. */
function projectWith(source: string, isInstalled = true): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'routes'), { recursive: true });
  writeFileSync(join(root, 'routes/v1.ts'), source);

  if (isInstalled) {
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
  }

  return root;
}

async function runIn(root: string, given: readonly string[]): Promise<readonly [code: number, said: string]> {
  const said: string[] = [];
  const say = (text: string): unknown => said.push(text);
  const code = await runLine({ root, input: process.stdin, build }, given, { print: say, printError: say });

  return [code, said.join('\n')];
}

test('a resource is written, formatted and served by version 1', async () => {
  const root = projectWith(version);
  const [code, said] = await runIn(root, words);

  expect([code, said.split('\n').length]).toEqual([0, 20]);
  expect(said).toEndWith('bunx orbel make migration create_products');
  expect(readFileSync(join(root, 'routes/v1.ts'), 'utf8')).toContain('productsRoutes(router, app)');
  expect(readFileSync(join(root, 'routes/v1/products.ts'), 'utf8')).toContain('router.get("/products", ');
  expect(readFileSync(join(root, 'src/products/index.ts'), 'utf8')).toContain('export { ProductsService }');
});

test('a resource goes in the last version', async () => {
  const root = projectWith(version);

  writeFileSync(join(root, 'routes/v2.ts'), version.replace('v1', 'v2'));
  await runIn(root, words);

  expect(readFileSync(join(root, 'routes/v1.ts'), 'utf8')).toBe(version);
  expect(readFileSync(join(root, 'routes/v2.ts'), 'utf8')).toContain('productsRoutes(router, app)');
});

test('a module that exists is never written again', async () => {
  const root = projectWith(version);

  await runIn(root, words);
  writeFileSync(join(root, 'src/products/index.ts'), 'mine');

  expect(await runIn(root, words)).toEqual([1, 'src/products exists already: nothing was written.']);
  expect(readFileSync(join(root, 'src/products/index.ts'), 'utf8')).toBe('mine');
});

test('a version written in another way stays as it is, and the lines to add are shown', async () => {
  const root = projectWith('export const v1 = 1;\n');
  const [code, said] = await runIn(root, words);

  expect([code, readFileSync(join(root, 'routes/v1.ts'), 'utf8')]).toEqual([0, 'export const v1 = 1;\n']);
  expect(said).toContain('\nAdd this code to routes/v1.ts:\nimport { productsRoutes } from');
});

test('a project without Prettier is told to format the files', async () => {
  expect(await runIn(projectWith(version, false), words)).toEqual([
    1,
    expect.stringContaining('bunx prettier --write .'),
  ]);
});

test('a folder that is no project is refused', async () => {
  expect(await runIn(tmpdir(), words)).toEqual([1, expect.stringContaining('at the root of the project')]);
});

/** A project with an `openapi.json` of these paths, each with a POST that takes a name. */
function projectOf(...paths: readonly string[]): string {
  const root = projectWith(version);
  const schema = { type: 'object', properties: { name: { type: 'string' } } };
  const post = { requestBody: { content: { 'application/json': { schema } } } };
  const document = { paths: Object.fromEntries(paths.map((path) => [path, { post }] as const)) };

  writeFileSync(join(root, 'openapi.json'), JSON.stringify(document));

  return root;
}

test('make api writes a module for each POST of the document, and leaves those that exist', async () => {
  const root = projectOf('/v1/products', '/v1/orders');

  await runIn(root, words);

  const [code, said] = await runIn(root, ['make', 'api']);

  expect(code).toBe(0);
  expect(said).toMatch(/Created: src\/orders\/[^]*\nAlready there: products$/);
  expect(readFileSync(join(root, 'routes/v1.ts'), 'utf8')).toContain('ordersRoutes(router, app)');
});

test('make api says what it could not write, and fails', async () => {
  expect(await runIn(projectOf('/v2/products', '/v1/data2'), ['make', 'api', 'openapi.json'])).toEqual([
    1,
    expect.stringMatching(/^Not written: \/v2\/products: There is no routes\/v2.ts[^]*\nNot written: \/v1\/data2: /),
  ]);
});

test('make api needs a document with a resource', async () => {
  expect(await runIn(projectOf(), ['make', 'api', 'none.json'])).toEqual([2, expect.stringContaining('no none.json')]);
  expect(await runIn(projectOf('/login'), ['make', 'api'])).toEqual([1, expect.stringContaining('has no POST')]);
});

test('the commands say what they write', () => {
  expect(makeCommands.map(({ name }) => name)).toEqual(['make api', 'make resource']);
});
