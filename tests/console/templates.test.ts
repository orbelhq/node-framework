import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, test } from 'bun:test';

import { sqlite } from '../../src/database/sqlite.ts';
import { resourcesOf } from '../../src/console/document.ts';
import { migrationOf, resourceFiles } from '../../src/console/resource.ts';
import { resourceTemplates } from '../../src/console/templates.ts';

const api = `import { App, type Config } from '@orbel/framework';

import { productLinesRoutes } from '../src/product-lines/product-line.routes.ts';

export function api(config: Config): App {
  return new App(config).version(1, productLinesRoutes);
}
`;

const schema = {
  required: ['name', 'order', 'tags', 'made_at'],
  properties: {
    name: { type: 'string', maxLength: 80 },
    order: { type: 'integer' },
    price: { type: 'number' },
    tags: { type: 'array', items: { type: 'string' } },
    size: { enum: ['s', 'm'] },
    is_sold: { type: 'boolean', nullable: true },
    made_at: { type: 'string', format: 'date-time' },
  },
};

const settings = {
  'package.json': '{ "type": "module" }',
  'tsconfig.json': JSON.stringify({ extends: resolve('tsconfig.json'), include: ['src', 'bootstrap', 'tests'] }),
};

/** The code of the resource, its migration and the API that serves it, by path. */
function written(): Readonly<Record<string, string>> {
  const post = { requestBody: { content: { 'application/json': { schema } } } };
  const [resource] = resourcesOf({ paths: { '/v1/product-lines': { post } } });

  if (resource === undefined || 'reason' in resource) {
    throw new Error('The resource was refused.');
  }

  const migration = migrationOf(resource, sqlite);

  return {
    ...settings,
    ...Object.fromEntries(resourceFiles(resource)),
    'bootstrap/routes.ts': api,
    'database/migrations/0001_create_product_lines.sql': migration,
  };
}

/** A project with this resource, that uses this framework and its tools. */
function newProject(): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  Object.entries(written()).forEach(([path, content]) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  });
  mkdirSync(join(root, 'node_modules/@orbel'), { recursive: true });
  symlinkSync(resolve('.'), join(root, 'node_modules/@orbel/framework'));
  readdirSync('node_modules')
    .filter((name) => !name.startsWith('.'))
    .forEach((name) => {
      symlinkSync(resolve('node_modules', name), join(root, 'node_modules', name));
    });

  return root;
}

test('the code of a resource passes the types and its own tests, for every type of field', () => {
  const root = newProject();
  const run = (...words: readonly string[]): string => {
    const { status, stdout, stderr } = spawnSync(process.execPath, words, { cwd: root, encoding: 'utf8' });

    return status === 0 ? 'passed' : `${stdout}${stderr}`;
  };

  expect(run('node_modules/typescript/bin/tsc', '--noEmit')).toBe('passed');
  expect(run('test')).toBe('passed');
}, 60_000);

test('a file has one place, named by the resource', () => {
  expect(Object.keys(resourceTemplates).every((path) => path.includes('{{path}}'))).toBe(true);
});
