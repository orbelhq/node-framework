import { afterEach, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { checkCommands } from '../../src/console/check.ts';
import { withoutApi } from '../../src/console/project.ts';
import { projectWith } from './sources.ts';

const { PATH } = process.env;
const { execPath, platform } = process;
const lines: string[] = [];

afterEach(() => {
  process.env['PATH'] = PATH;
  process.execPath = execPath;
  Object.defineProperty(process, 'platform', { value: platform });
  lines.length = 0;
});

/** A project whose Node.js and package managers write their words, and fail when these hold the text. */
function projectFailingOn(text: string): string {
  const root = projectWith({});

  for (const program of ['node', 'npm', 'pnpm', 'cmd']) {
    writeFileSync(join(root, program), `#!/bin/sh\necho "$@"\ncase "$*" in *${text}*) exit 3 ;; esac\n`);
    chmodSync(join(root, program), 0o755);
  }

  process.env['PATH'] = `${root}:${String(PATH)}`;
  process.execPath = join(root, 'node');

  return root;
}

function check(root: string, ...words: readonly string[]): unknown {
  const print = (line: string): unknown => lines.push(line);

  return checkCommands[0]?.run({
    root,
    source: import.meta.dirname,
    input: process.stdin,
    build: withoutApi,
    words,
    options: {},
    print,
  });
}

const testLine = [
  '--env-file=.env.test --test --test-timeout=60000 --experimental-test-coverage',
  '--test-coverage-include={src,bootstrap,database}/**/*.ts --test-coverage-lines=100 --test-coverage-functions=100',
  'tests/**/*.test.ts',
].join(' ');

test('a check runs the tools of the project, with the rules of the framework', () => {
  const steps = [
    { name: 'format', passed: true, output: 'node_modules/prettier/bin/prettier.cjs --check . !**/pnpm-lock.yaml\n' },
    { name: 'types', passed: true, output: 'node_modules/typescript/bin/tsc --noEmit\n' },
    {
      name: 'lint',
      passed: true,
      output: 'node_modules/eslint/bin/eslint.js --flag unstable_native_nodejs_ts_config --max-warnings 0 .\n',
    },
    { name: 'guard', passed: true, output: '' },
    { name: 'test', passed: true, output: `${testLine}\n` },
    { name: 'audit', passed: true, output: 'audit\n' },
  ];

  expect(check(projectFailingOn('nothing'))).toEqual({ value: { passed: true, steps }, text: '', code: 0 });
  expect(lines).toEqual(['✓ format', '✓ types', '✓ lint', '✓ guard', '✓ test', '✓ audit']);
});

test('a step that fails shows its output, and the next ones still run', () => {
  expect(check(projectFailingOn('tsc'))).toMatchObject({ value: { passed: false }, code: 1 });
  expect(lines).toHaveLength(6);
  expect(lines[1]).toBe('✗ types\nnode_modules/typescript/bin/tsc --noEmit');
});

test('the words name the steps to run, in the order of the check', () => {
  expect(check(projectFailingOn('tsc'), 'guard', 'format')).toMatchObject({ code: 0 });
  expect(lines).toEqual(['✓ format', '✓ guard']);
});

/** The folder of a project in the workspace of the root, whose packages are at the root. */
function workspaceOf(root: string): string {
  const project = join(root, 'apps', 'api');

  mkdirSync(project, { recursive: true });
  mkdirSync(join(root, 'node_modules', 'typescript', 'bin'), { recursive: true });
  writeFileSync(join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '');
  writeFileSync(join(root, 'pnpm-lock.yaml'), '');

  return project;
}

test('in a pnpm workspace, the tools are those of the root, and pnpm audits', () => {
  const project = workspaceOf(projectFailingOn('nothing'));

  expect(check(project, 'types')).toMatchObject({
    value: { steps: [{ output: '../../node_modules/typescript/bin/tsc --noEmit\n' }] },
  });
  writeFileSync(join(project, '../../npm'), '#!/bin/sh\nexit 3\n');
  expect(check(project, 'audit')).toMatchObject({ value: { steps: [{ output: 'audit\n' }] }, code: 0 });
});

test('an audit that finds a vulnerability fails in a pnpm workspace too', () => {
  expect(check(workspaceOf(projectFailingOn('audit')), 'audit')).toMatchObject({ value: { passed: false }, code: 1 });
});

test('npm goes through the shell of Windows, where it is a batch file', () => {
  const root = projectFailingOn('nothing');

  Object.defineProperty(process, 'platform', { value: 'win32' });

  expect(check(root, 'audit')).toMatchObject({ value: { steps: [{ output: '/d /c npm audit\n' }] }, code: 0 });
});

// As pnpm writes it: Prettier would put spaces inside the braces.
const pnpmLockfile = `lockfileVersion: '9.0'

packages:

  zod@4.6.7:
    resolution: {integrity: sha512-orbel}
`;

/** A project that the real Prettier accepts, but for the files given. */
function formattedProjectWith(files: Readonly<Record<string, string>>): string {
  const root = projectWith({
    'package.json': '{}\n',
    'tsconfig.json': '{}\n',
    '.prettierrc.json': '{ "printWidth": 120, "singleQuote": true }\n',
    ...files,
  });

  symlinkSync(resolve('node_modules'), join(root, 'node_modules'));

  return root;
}

test('in a project of its own, the lockfile of pnpm is not checked and stays as pnpm wrote it', () => {
  const root = formattedProjectWith({ 'pnpm-lock.yaml': pnpmLockfile });

  expect(check(root, 'format')).toMatchObject({ code: 0 });
  expect(lines).toEqual(['✓ format']);
  expect(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')).toBe(pnpmLockfile);
});

test('in a pnpm workspace, a project passes with the lockfile at the root', () => {
  const root = formattedProjectWith({ 'pnpm-lock.yaml': pnpmLockfile, 'apps/api/package.json': '{}\n' });

  expect(check(join(root, 'apps', 'api'), 'format')).toMatchObject({ code: 0 });
  expect(lines).toEqual(['✓ format']);
});

test('another YAML file out of format still fails, beside the lockfile of pnpm', () => {
  const root = formattedProjectWith({ 'pnpm-lock.yaml': pnpmLockfile, 'compose.yaml': 'services: {api: {}}\n' });

  expect(check(root, 'format')).toMatchObject({ value: { passed: false }, code: 1 });
  expect(lines[0]).toContain('compose.yaml');
  expect(lines[0]).not.toContain('pnpm-lock.yaml');
});

test('an unknown step is refused before any runs', () => {
  expect(() => check(projectFailingOn('nothing'), 'format', 'coffee')).toThrow('Unknown step "coffee"');
  expect(lines).toEqual([]);
});
