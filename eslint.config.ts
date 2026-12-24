// The limits of AGENTS.md, which the projects have too. `bun run lint` fails on any issue and
// tests/eslint-config.test.ts pins every value: loosening one fails the tests.
import { defineConfig } from 'eslint/config';

import { detour, limits, runtimeImports, runtimeModules } from './src/eslint/index.ts';
import { dynamicImport, strictSyntax } from './src/eslint/limits.ts';

const facadeMessage = 'Another module is reached through its façade, <module>/index.ts (AGENTS.md, Architecture).';
const moduleImports = [
  runtimeModules,
  detour,
  { group: ['../*/*', '!../*/index.ts', '../../*'], message: facadeMessage },
];
const enterModule = { group: ['./*/**', '!./*/index.ts'], message: facadeMessage };

export default defineConfig(
  limits(import.meta.dirname),
  {
    files: ['src/**/*'],
    rules: { 'no-restricted-imports': ['error', { paths: runtimeImports, patterns: moduleImports }] },
  },
  {
    files: ['src/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: runtimeImports, patterns: [...moduleImports, enterModule] }],
    },
  },
  // The only exception (AGENTS.md, Limits): the seeds of a project are known when it runs, by the files of a folder.
  {
    files: ['src/http/seeds.ts'],
    rules: { 'no-restricted-syntax': ['error', ...strictSyntax.filter((refused) => refused !== dynamicImport)] },
  },
);
