import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { command } from './command.ts';

const words = ['make', 'resource', 'Product', 'name:string'];
const version = "import { a } from 'a';\nexport function v1(router: Router, database: Database): void {\n  a();\n}\n";

/** A project with this version 1, and with the tools of this repository when it was installed. */
function projectWith(source: string, isInstalled = true): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'src/routes'), { recursive: true });
  writeFileSync(join(root, 'src/routes/v1.ts'), source);

  if (isInstalled) {
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
  }

  return root;
}

function runIn(root: string, given: readonly string[]): readonly [code: number, said: string] {
  const said: string[] = [];
  const code = command(given, { root, print: (text) => said.push(text) });

  return [code, said.join('\n')];
}

test('a resource is written, formatted and served by version 1', () => {
  const root = projectWith(version);
  const [code, said] = runIn(root, words);

  expect([code, said.split('\n').length]).toEqual([0, 11]);
  expect(readFileSync(join(root, 'src/routes/v1.ts'), 'utf8')).toContain('productsRoutes(router, new ProductsService(');
  expect(readFileSync(join(root, 'src/modules/products/index.ts'), 'utf8')).toContain('export { ProductsService }');
});

test('a module that exists is never written again', () => {
  const root = projectWith(version);

  runIn(root, words);
  writeFileSync(join(root, 'src/modules/products/index.ts'), 'mine');

  expect(runIn(root, words)).toEqual([1, 'The module src/modules/products exists already: nothing was written.']);
  expect(readFileSync(join(root, 'src/modules/products/index.ts'), 'utf8')).toBe('mine');
});

test('a version written in another way stays as it is, and the lines to add are shown', () => {
  const root = projectWith('export const v1 = 1;\n');
  const [code, said] = runIn(root, words);

  expect([code, readFileSync(join(root, 'src/routes/v1.ts'), 'utf8')]).toEqual([0, 'export const v1 = 1;\n']);
  expect(said).toStartWith('Add these lines to src/routes/v1.ts:\nimport { productsRoutes, ProductsService }');
});

test('a project without Prettier is told to format the files', () => {
  expect(runIn(projectWith(version, false), words)).toEqual([1, expect.stringContaining('bunx prettier --write src')]);
});

test('a folder that is no project is refused', () => {
  expect(runIn(tmpdir(), words)).toEqual([1, expect.stringContaining('at the root of the project')]);
});

test.each([
  [[], 0],
  [['make', 'coffee'], 1],
])('%j shows the usage', (given, code) => {
  const [ended, said] = runIn('.', given);

  expect(ended).toBe(code);
  expect(said).toStartWith('orbel make resource Product');
});
