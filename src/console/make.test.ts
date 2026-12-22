import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { runLine } from './console.ts';
import { makeCommands } from './make.ts';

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

  expect([code, said.split('\n').length]).toEqual([0, 16]);
  expect(said).toEndWith('bunx orbel make migration create_products');
  expect(readFileSync(join(root, 'routes/v1.ts'), 'utf8')).toContain('productsRoutes(router, app)');
  expect(readFileSync(join(root, 'src/products/index.ts'), 'utf8')).toContain('export { ProductsService }');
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
  expect(said).toContain('\nAdd these lines to routes/v1.ts:\nimport { productsRoutes } from');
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

test('the commands say what they write', () => {
  expect(makeCommands.map(({ name }) => name)).toEqual(['make resource']);
});
