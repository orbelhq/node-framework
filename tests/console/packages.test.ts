import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { installed, auditor } from '../../src/console/packages.ts';

/** The project `apps/api` of a new repository that holds these empty files, by path from its root. */
function projectBeside(...files: readonly string[]): string {
  const repository = mkdtempSync(join(tmpdir(), 'orbel-'));
  const project = join(repository, 'apps', 'api');

  mkdirSync(join(project, 'node_modules'), { recursive: true });
  mkdirSync(join(repository, 'node_modules'));
  files.forEach((file) => {
    writeFileSync(join(repository, file), '');
  });

  return project;
}

test('a program is the one of the project, before the one of the repository', () => {
  const project = projectBeside('node_modules/tool.js', 'apps/api/node_modules/tool.js');

  expect(installed(project, 'tool.js')).toBe(join('node_modules', 'tool.js'));
});

test('a program at the root of the repository is found from the project', () => {
  expect(installed(projectBeside('node_modules/tool.js'), 'tool.js')).toBe(join('../../node_modules', 'tool.js'));
});

test('a program that nothing installs keeps the path of the project, for the error to name', () => {
  expect(installed(projectBeside(), 'tool.js')).toBe(join('node_modules', 'tool.js'));
});

test('the nearest lockfile names the program that audits', () => {
  expect(auditor(projectBeside('pnpm-lock.yaml'))).toBe('pnpm');
  expect(auditor(projectBeside('package-lock.json'))).toBe('npm');
  expect(auditor(projectBeside('pnpm-lock.yaml', 'apps/api/package-lock.json'))).toBe('npm');
  expect(auditor(projectBeside('package-lock.json', 'apps/api/pnpm-lock.yaml'))).toBe('pnpm');
});

test('npm audits without a lockfile, or with both in a folder', () => {
  expect(auditor(projectBeside())).toBe('npm');
  expect(auditor(projectBeside('package-lock.json', 'pnpm-lock.yaml'))).toBe('npm');
});
