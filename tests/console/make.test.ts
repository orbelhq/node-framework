import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { App } from '../../src/http/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { runLine } from '../../src/console/console.ts';
import { makeCommands } from '../../src/console/make.ts';

const words = ['make', 'resource', 'Product', 'name:string'];
const version = "import { a } from 'a';\nconst v1 = [a];\nnew App(config).version(1, ...v1);\n";

const build = (): App => new App(testConfig());

/** A project with this `bootstrap/routes.ts`, and with the tools of this repository when it was installed. */
function projectWith(source: string, isInstalled = true): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'bootstrap'), { recursive: true });
  writeFileSync(join(root, 'bootstrap/routes.ts'), source);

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

  expect([code, said.split('\n').length]).toEqual([0, 10]);
  expect(said).toEndWith('npx orbel migrate');
  expect(readFileSync(join(root, 'bootstrap/routes.ts'), 'utf8')).toContain('const v1 = [a, productsRoutes];');
  expect(readFileSync(join(root, 'src/products/product.routes.ts'), 'utf8')).toContain('.get("/products")');
  expect(readFileSync(join(root, 'database/migrations/0001_create_products.sql'), 'utf8')).toContain(
    'CREATE TABLE products (',
  );
});

test('a resource goes in the last version', async () => {
  const root = projectWith('const v1 = [a];\nconst v2 = [a];\nnew App(config).version(1, ...v1).version(2, ...v2);\n');

  await runIn(root, words);

  expect(readFileSync(join(root, 'bootstrap/routes.ts'), 'utf8')).toMatch(/v1 = \[a\];[^]*v2 = \[a, productsRoutes\];/);
});

test('a domain that exists is never written again', async () => {
  const root = projectWith(version);

  await runIn(root, words);
  writeFileSync(join(root, 'src/products/product.routes.ts'), 'mine');

  expect(await runIn(root, words)).toEqual([1, 'src/products exists already: nothing was written.']);
  expect(readFileSync(join(root, 'src/products/product.routes.ts'), 'utf8')).toBe('mine');
});

test('nothing is written for an API whose versions are written in another way', async () => {
  const root = projectWith('export const mine = 1;\n');

  expect(await runIn(root, words)).toEqual([1, expect.stringContaining('has no such version')]);
  expect(existsSync(join(root, 'src/products'))).toBe(false);
});

test('a project without Prettier is told to format the files', async () => {
  expect(await runIn(projectWith(version, false), words)).toEqual([
    1,
    expect.stringContaining('npx prettier --write .'),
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

test('make api writes a domain for each POST of the document, and leaves those that exist', async () => {
  const root = projectOf('/v1/products', '/v1/orders');

  await runIn(root, words);

  const [code, said] = await runIn(root, ['make', 'api']);

  expect(code).toBe(0);
  expect(said).toMatch(/Created: src\/orders\/[^]*\nAlready there: products$/);
  expect(readFileSync(join(root, 'bootstrap/routes.ts'), 'utf8')).toContain('[a, productsRoutes, ordersRoutes]');
});

test('make api says what it could not write, and fails', async () => {
  const root = projectOf('/v2/products', '/v1/data2');

  expect(await runIn(root, ['make', 'api', 'openapi.json'])).toEqual([
    1,
    expect.stringMatching(/^Created: src\/products\/[^]*\nNot written: \/v1\/data2: /),
  ]);
  expect(readFileSync(join(root, 'bootstrap/routes.ts'), 'utf8')).toContain('const v2 = [productsRoutes];');
});

test('make api says when the file of the routes is written in another way', async () => {
  const root = projectOf('/v1/products');

  writeFileSync(join(root, 'bootstrap/routes.ts'), 'export const mine = 1;\n');

  expect(await runIn(root, ['make', 'api'])).toEqual([1, expect.stringMatching(/Not written: \/v1\/products: /)]);
  expect(existsSync(join(root, 'src/products'))).toBe(false);
});

test('make api needs a document with a resource', async () => {
  expect(await runIn(projectOf(), ['make', 'api', 'none.json'])).toEqual([2, expect.stringContaining('no none.json')]);
  expect(await runIn(projectOf('/login'), ['make', 'api'])).toEqual([1, expect.stringContaining('has no POST')]);
});

test('the commands say what they write', () => {
  expect(makeCommands.map(({ name }) => name)).toEqual(['make api', 'make resource']);
});
