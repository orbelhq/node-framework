import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'bun:test';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

import { limits } from '../../src/eslint/limits.ts';
import { projectOf } from './typed.ts';

// Type-aware rules need files on disk: the snippets below are linted with every other rule of the configuration.
const linter = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    ...limits(resolve('.')),
    tseslint.configs.disableTypeChecked,
    { languageOptions: { parserOptions: { projectService: false } } },
  ],
});

const tree = 'src/routing/tree.ts';

async function rulesOf(code: string, filePath: string): Promise<(string | null)[]> {
  const [result] = await linter.lintText(`${code}\n`, { filePath });

  return result?.messages.map((message) => message.ruleId) ?? [];
}

const refusals: [string, string, string][] = [
  [
    'complexity',
    'export const sign = (n: number) => (n > 5 ? 5 : n > 4 ? 4 : n > 3 ? 3 : n > 2 ? 2 : n > 1 ? 1 : 0);',
    'complexity',
  ],
  [
    'three nested blocks',
    `export function deep(n: number) {
  if (n) {
    if (n > 1) {
      if (n > 2) {
        return 1;
      }
    }
  }
  return 0;
}`,
    'max-depth',
  ],
  [
    'two blocks in a function literal',
    `export function keep(n: number[]) {
  return n.filter((v) => {
    if (v) {
      if (v > 1) {
        return true;
      }
    }
    return false;
  });
}`,
    'no-restricted-syntax',
  ],
  [
    'a function literal in two blocks',
    `export function run(n: number[]) {
  if (n.length) {
    for (const m of n) {
      n.forEach((v) => v + m);
    }
  }
}`,
    'no-restricted-syntax',
  ],
  [
    'a block in a function literal in a block',
    `export function run(n: number[]) {
  if (n.length) {
    n.forEach((v) => {
      if (v) {
        n.pop();
      }
    });
  }
}`,
    'no-restricted-syntax',
  ],
  [
    'a constructor with four parameters',
    `export class Point {
  readonly sum: number;
  constructor(x: number, y: number, z: number, t: number) {
    this.sum = x + y + z + t;
  }
}`,
    '@typescript-eslint/max-params',
  ],
  ['a dynamic import', "export const loaded = await import('./node.ts');", 'no-restricted-syntax'],
  ['a type import expression', "export type Loaded = import('./node.ts').Node;", 'no-restricted-syntax'],
  ['a Bun API', 'export const runtime = Bun.version;', 'no-restricted-globals'],
  ['a Bun module', "import { serve } from 'bun';\nexport const run = serve;", 'no-restricted-imports'],
];

test.each(refusals)('the limits refuse %s', async (_case, code, rule) => {
  expect(await rulesOf(code, tree)).toContain(rule);
});

// Each kind of declaration binds a vague name: every one is refused.
const vagueDeclarations = [
  'export const userData = 1;',
  'export const $data = 1;',
  'export const RAW_DATA = 1;',
  'export const rawDATA = 1;',
  'export const { data } = { data: 1 };',
  'export const [tmp] = [1];',
  'export const count = (...items: number[]) => items.length;',
  'export const count = (items = [1]) => items.length;',
  'export function helper() {}',
  'export const count = (items: number[]) => items.length;',
  'export function count(items: number[]): number;',
  'export function readItem(): void;',
  'try {\n  JSON.parse("1");\n} catch (temp) {\n  JSON.stringify(temp);\n}',
  'export class Manager {}',
  'export const Service = class Manager {};',
  'export class Service {\n  data = 1;\n}',
  'export class Service {\n  #data = 1;\n}',
  'export class Service {\n  getData() {}\n}',
  'export class Service {\n  #helper() {}\n}',
  'export class Service {\n  accessor data = 1;\n}',
  'export interface UserData {\n  id: number;\n}',
  'export type UserItems = number[];',
  'export function first<TItem>(list: TItem[]) {\n  return list[0];\n}',
  "import { join as joinUtils } from 'node:path';\nexport const paths = joinUtils;",
  "import utils from 'node:path';\nexport const paths = utils;",
  "import * as fooPath from 'node:path';\nexport const paths = fooPath;",
];

test.each(vagueDeclarations)('the limits refuse a vague name in %s', async (code) => {
  expect(await rulesOf(code, tree)).toContain('no-restricted-syntax');
});

// Every way to leave a test out is refused.
const skippedTests = ['describe', 'it', 'suite', 'test'].flatMap((object) =>
  ['only', 'skip', 'skipIf', 'todo', 'todoIf', 'if', 'failing', 'expectFailure'].map(
    (property) => `${object}.${property}`,
  ),
);

test.each(skippedTests)('the limits refuse %s', async (call) => {
  const code = `import { describe, it, test } from 'bun:test';\nexport const left = [describe, it, test, ${call}];`;

  expect(await rulesOf(code, 'tests/routing/tree.test.ts')).toEqual(['no-restricted-properties']);
});

const allowed: [string, string, string][] = [
  [
    'an else if',
    `export function sign(n: number) {
  if (n > 0) {
    return 1;
  } else if (n < 0) {
    return -1;
  }
  return 0;
}`,
    tree,
  ],
  ['a function literal without a block', 'export const next = (n: number[]) => n.map((v) => v + 1);', tree],
  ['a name that only contains a vague word', 'export const database = 1;\nexport const TEMPLATE = 2;', tree],
  ['object keys of the wire contract', 'export const body = { data: [], meta: { total: 0 } };', tree],
];

test.each(allowed)('the limits allow %s', async (_case, code, filePath) => {
  expect(await rulesOf(code, filePath)).toEqual([]);
});

test.each([
  ...['only', 'skip', 'todo', 'expectFailure'].map((name) => `test('a', { ${name}: true }, () => 1);`),
  ...['describe', 'it', 'suite'].map((name) => `${name}('a', { skip: true }, () => 1);`),
  "test('a', { 'skip': true }, () => 1);",
  "test('a', { ['skip']: true }, () => 1);",
  "test('a', { ...options }, () => 1);",
  "test('a', options, () => 1);",
  "test('a', (context) => context.test('b', { skip: true }, () => 1));",
  "import { todo } from 'node:test';",
  "import { test as check } from 'node:test';",
  "import check from 'node:test';",
  "import * as runner from 'node:test';",
])('a test of Node.js is left out neither by an option nor by another name: %s', async (code) => {
  expect(await rulesOf(code, 'tests/routing/tree.test.ts')).toContain('no-restricted-syntax');
});

test('a test of Node.js needs no await, and any other promise does', async () => {
  const code = "import { test } from 'node:test';\n\ntest('a', { timeout: 5 }, () => undefined);\nPromise.resolve();\n";
  const root = projectOf({ 'src/tree.test.ts': code });
  const typed = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: limits(root) });
  const [result] = await typed.lintFiles('src/tree.test.ts');

  rmSync(root, { recursive: true });

  expect(result?.messages.map(({ ruleId, line }) => [ruleId, line])).toEqual([
    ['@typescript-eslint/no-floating-promises', 4],
  ]);
});
