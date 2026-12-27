import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

import js from '@eslint/js';
import { ESLint, type Linter } from 'eslint';
import tseslint from 'typescript-eslint';

import { dynamicImport } from '../src/eslint/limits.ts';

interface ResolvedConfig {
  rules: Record<string, unknown>;
  linterOptions: unknown;
}

const eslint = new ESLint();
const severities: Record<string, number> = { error: 2, warn: 1, off: 0 };
const severityOf = (setting: unknown) => severities[String([setting].flat()[0])] ?? [setting].flat()[0];
const withoutImports = (rules: Record<string, unknown>) =>
  Object.entries(rules).filter(([rule]) => rule !== 'no-restricted-imports');

async function resolve(path: string): Promise<ResolvedConfig> {
  return (await eslint.calculateConfigForFile(path)) as ResolvedConfig;
}

// Every TypeScript or JavaScript file of the repository, and the paths that framework code will take.
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts', '*.js'])
  .toString()
  .split('\n')
  .filter(Boolean);
const paths = [...new Set([...tracked, 'src/main.ts', 'src/routing/tree.ts', 'tests/routing/tree.test.ts'])];
const canonical = await resolve('src/routing/tree.ts');

// The only file with an exception: it loads the files that Orbel finds in the folders of a project.
const loader = 'src/http/files.ts';

test('the file that loads those of a project may import dynamically, and has every other rule', async () => {
  const { rules } = await resolve(loader);
  const syntax = canonical.rules['no-restricted-syntax'] as readonly unknown[];
  const strict = syntax.filter((refused) => !isDeepStrictEqual(refused, dynamicImport));

  expect(await eslint.isPathIgnored(loader)).toBe(false);
  expect(strict).toHaveLength(syntax.length - 1);
  expect(withoutImports(rules)).toEqual(withoutImports({ ...canonical.rules, 'no-restricted-syntax': strict }));
});

test.each(paths.filter((path) => path !== loader))(
  '%s is linted, with the same rules as every other file',
  async (path) => {
    const resolved = await resolve(path);

    expect(await eslint.isPathIgnored(path)).toBe(false);
    expect(withoutImports(resolved.rules)).toEqual(withoutImports(canonical.rules));
  },
);

const presets: Linter.Config[] = [
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
];
const presetRules = Object.entries(
  Object.assign({}, ...presets.map((preset) => preset.rules ?? {})) as Record<string, unknown>,
).filter(([, setting]) => severityOf(setting) !== 0);

test.each(presetRules)('%s, turned on by a preset, stays an error', (rule) => {
  expect(severityOf(canonical.rules[rule])).toBe(2);
});

// The limits of AGENTS.md.
const pinnedRules: Record<string, unknown> = {
  complexity: [2, { max: 5 }],
  'max-statements': [2, { max: 12 }],
  'orbel/max-lines-per-function': [2, { max: 20 }],
  'max-depth': [2, { max: 2 }],
  'max-lines': [2, { max: 300, skipBlankLines: false, skipComments: false }],
  'max-len': [2, { code: 120 }],
  '@typescript-eslint/max-params': [2, { max: 3 }],
  '@typescript-eslint/ban-ts-comment': [
    2,
    { 'ts-check': false, 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true },
  ],
};

test.each(Object.entries(pinnedRules))('the configuration pins %s', (rule, setting) => {
  expect(canonical.rules[rule]).toEqual(setting);
});

test('the configuration ignores every inline directive and reports it', () => {
  expect(canonical.linterOptions).toEqual({
    noInlineConfig: true,
    reportUnusedDisableDirectives: 2,
    reportUnusedInlineConfigs: 2,
  });
});

test('the configuration holds no warning', () => {
  expect(Object.values(canonical.rules).map(severityOf)).not.toContain(1);
});

// Type-aware rules need files on disk: the snippets below are linted with every other rule of the configuration.
const linter = new ESLint({
  overrideConfig: [
    tseslint.configs.disableTypeChecked,
    { languageOptions: { parserOptions: { projectService: false } } },
  ],
});

async function rulesOf(path: string, imported: string): Promise<(string | null)[]> {
  const code = `import { node } from '${imported}';\nexport const at = node;\n`;
  const [result] = await linter.lintText(code, { filePath: path });

  return result?.messages.map(({ ruleId }) => ruleId) ?? [];
}

test.each([
  ['src/routing/tree.ts', './node.ts'],
  ['src/routing/tree.ts', '../http/index.ts'],
  ['src/main.ts', './http/index.ts'],
  ['tests/routing/tree.test.ts', '../../src/routing/tree.ts'],
])('%s may import %s', async (path, imported) => {
  expect(await rulesOf(path, imported)).toEqual([]);
});

test.each([
  ['src/routing/tree.ts', '../http/request.ts'],
  ['src/routing/tree.ts', './../http/request.ts'],
  ['src/routing/match/path.ts', '../../http/index.ts'],
  ['src/main.ts', './http/request.ts'],
])('%s never imports %s, behind a façade', async (path, imported) => {
  expect(await rulesOf(path, imported)).toEqual(['no-restricted-imports']);
});
