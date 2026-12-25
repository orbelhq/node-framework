import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import manifest from '../package.json' with { type: 'json' };
import tsconfig from '../tsconfig.json' with { type: 'json' };

// The strict options of AGENTS.md: turning one off fails this test.
const strictOptions = [
  'strict',
  'checkJs',
  'exactOptionalPropertyTypes',
  'noUncheckedIndexedAccess',
  'noImplicitOverride',
  'noImplicitReturns',
  'noFallthroughCasesInSwitch',
  'noPropertyAccessFromIndexSignature',
  'noUnusedLocals',
  'noUnusedParameters',
  'erasableSyntaxOnly',
  'verbatimModuleSyntax',
  'isolatedModules',
  'forceConsistentCasingInFileNames',
] as const;

test.each(strictOptions)('tsconfig.json turns %s on', (option) => {
  expect(tsconfig.compilerOptions[option]).toBe(true);
});

test('tsconfig.json allows neither unreachable code, unused labels nor unchecked libraries', () => {
  const { allowUnreachableCode, allowUnusedLabels, skipLibCheck } = tsconfig.compilerOptions;

  expect([allowUnreachableCode, allowUnusedLabels, skipLibCheck]).toEqual([false, false, false]);
});

test('tsconfig.json checks src, tests, servers and the root files, and excludes nothing', () => {
  expect([tsconfig.include, Object.keys(tsconfig)]).toEqual([
    ['src', 'tests', 'servers', '*.ts'],
    ['compilerOptions', 'include'],
  ]);
});

test('bunfig.toml keeps the coverage of every line and function, and the tests away from a hook', () => {
  const settings = readFileSync('bunfig.toml', 'utf8').replace(/^#.*\n/gm, '');

  expect(settings).toBe(
    '[test]\npreload = ["./tests/git.ts"]\ncoverage = true\ncoverageThreshold = 1\ncoverageSkipTestFiles = true\n',
  );
});

test('Prettier keeps its settings in .prettierrc.json alone', () => {
  expect(JSON.parse(readFileSync('.prettierrc.json', 'utf8'))).toEqual({ printWidth: 120, singleQuote: true });
  expect(Object.keys(manifest)).not.toContain('prettier');
});

test('package.json runs every step of the check', () => {
  expect(manifest.scripts).toEqual({
    check: 'bun run format && bun run types && bun run lint && bun run guard && bun run test && bun run audit',
    format: 'prettier --check .',
    types: 'tsc --noEmit',
    lint: 'bun --bun eslint --max-warnings 0 .',
    guard: 'sh scripts/guard.sh',
    test: 'bun test',
    audit: 'bun audit',
    node: "node --import ./servers/bun/register.ts --test 'tests/http/*.test.ts'",
    consumer: 'sh scripts/consumer.sh',
    servers: 'node --test servers/*.ts',
    prepare: 'git config core.hooksPath .githooks',
  });
});
