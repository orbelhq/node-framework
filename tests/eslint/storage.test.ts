import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Linter } from 'eslint';
import { expect, test } from 'bun:test';

import { project } from '../../src/eslint/project.ts';
import { storageRule } from '../../src/eslint/storage.ts';
import { importing, linterOf, type Rules, rulesWith } from './linter.ts';

/** The rules of the project that a folder holds, by the layers that its domains have now. */
function rulesIn(root: string): Rules {
  return rulesWith(linterOf(root, project(root)));
}

const rulesOf = rulesIn(resolve('.'));

const orms = [
  'drizzle-orm',
  'drizzle-orm/node-postgres',
  '@prisma/client',
  'typeorm',
  'sequelize',
  '@sequelize/core',
  '@mikro-orm/postgresql',
  'objection',
];

test.each(orms)('%s is for the storage of a domain, and a controller never imports it', async (orm) => {
  const code = importing(orm, 'orm');
  const refused = ['src/users/controller.ts', 'src/users/user.controller.ts', 'src/orders/interfaces/controller.ts'];
  const accepted = [
    'src/users/service.ts',
    'src/users/user.service.ts',
    'src/users/user.ts',
    'src/users/user.table.ts',
    'src/users/queries/late-users.ts',
    'src/orders/infrastructure/sql-orders.ts',
  ];

  expect(await Promise.all(refused.map((file) => rulesOf(code, file)))).toEqual(
    refused.map(() => ['no-restricted-imports']),
  );
  expect(await Promise.all(accepted.map((file) => rulesOf(code, file)))).toEqual(accepted.map(() => []));
});

test.each([
  'src/main.ts',
  'src/orm.ts',
  'src/users/params.ts',
  'src/users/response.ts',
  'src/users/routes.ts',
  'src/orders/module.ts',
  'src/orders/interfaces/routes.ts',
  'src/orders/domain/order.ts',
  'src/orders/domain/rules/total.ts',
  'src/orders/application/place-order.ts',
  'bootstrap/app.ts',
  'bootstrap/orm.ts',
  'bootstrap/routes.ts',
  'bootstrap/middleware/audit.ts',
  'database/schema.ts',
  'database/seeds/users.ts',
])('%s never imports an ORM', async (file) => {
  expect(await rulesOf(importing('drizzle-orm', 'eq'), file)).toEqual(['no-restricted-imports']);
});

test.each(['domain', 'application', 'infrastructure', 'interfaces'])(
  'a domain with %s/ leaves the ORM to its infrastructure',
  async (layer) => {
    const root = mkdtempSync(join(tmpdir(), 'orbel-'));
    const flat = rulesIn(root);
    const code = importing('objection', 'Model');
    const beside = ['order.service.ts', 'order.table.ts', 'order.ts', 'module.ts', 'queries/late-orders.ts'];

    mkdirSync(join(root, 'src/orders', layer), { recursive: true });

    const layered = rulesIn(root);
    const rules = (files: readonly string[], of: Rules) => Promise.all(files.map((file) => of(code, file)));
    const orders = beside.map((file) => `src/orders/${file}`);

    expect(await rules(orders, layered)).toEqual(orders.map(() => ['no-restricted-imports']));
    expect(await rules(['src/orders/infrastructure/sql-orders.ts', 'src/users/user.service.ts'], layered)).toEqual([
      [],
      [],
    ]);
    expect(await rules(['src/orders/order.service.ts'], flat)).toEqual([[]]);
  },
);

test.each([
  'src/users/controller.ts',
  'src/users/routes.ts',
  'src/users/params.ts',
  'src/users/response.ts',
  'src/users/jobs.ts',
  'src/orders/module.ts',
  'src/orders/interfaces/controller.ts',
  'src/orders/interfaces/reads/list.ts',
  'src/orders/domain/order.ts',
  'src/orders/application/place-order.ts',
  'bootstrap/app.ts',
  'bootstrap/routes.ts',
  'bootstrap/middleware/audit.ts',
])('%s neither writes a query nor knows the driver', async (file) => {
  const drivers = ['pg', 'mysql2/promise', 'mariadb', 'postgres', 'better-sqlite3', 'sqlite3', 'node:sqlite'];
  const found = [...drivers, 'kysely', 'kysely/helpers/postgres'].map((path) => rulesOf(importing(path, 'sql'), file));

  expect(await Promise.all(found)).toEqual(found.map(() => ['no-restricted-imports']));
});

test('bootstrap/app.ts alone gives the driver of Orbel', async () => {
  const code = importing('@orbel/framework/postgres', 'postgres');

  expect(await rulesOf(code, 'bootstrap/app.ts')).toEqual([]);
  expect(await rulesOf(code, 'bootstrap/routes.ts')).toEqual(['no-restricted-imports']);
  expect(await rulesOf(code, 'src/orders/interfaces/controller.ts')).toEqual(['no-restricted-imports']);
});

/** The rules that a file of `src/orders/` breaks, in a project where this domain is in layers. */
function layeredRules(code: string, file: string): Promise<(string | null)[]> {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'src/orders/infrastructure'), { recursive: true });

  return rulesIn(root)(code, `src/orders/${file}`);
}

function besideLayers(path: string, name: string, file: string): Promise<(string | null)[]> {
  return layeredRules(importing(path, name), file);
}

test.each(['service.ts', 'order.service.ts'])('beside the layers, %s only hands the storage over', async (file) => {
  expect(await besideLayers('@orbel/framework/data', 'Storage', file)).toEqual([]);
  expect(await besideLayers('@orbel/framework/data', 'Table', file)).toEqual(['no-restricted-imports']);
  expect(await besideLayers('kysely', 'sql', file)).toEqual(['no-restricted-imports']);
  expect(await besideLayers('pg', 'Pool', file)).toEqual(['no-restricted-imports']);
});

test.each(['order.ts', 'order.table.ts', 'queries/late-orders.ts', 'jobs.ts', 'receipt.job.ts'])(
  'beside the layers, %s knows no storage',
  async (file) => {
    expect(await besideLayers('@orbel/framework/data', 'Storage', file)).toEqual(['no-restricted-imports']);
    expect(await besideLayers('kysely', 'sql', file)).toEqual(['no-restricted-imports']);
  },
);

test('the infrastructure of a domain in layers writes its queries', async () => {
  expect(await besideLayers('kysely', 'sql', 'infrastructure/sql-orders.ts')).toEqual([]);
});

test('a package whose name starts as that of an ORM is not one', async () => {
  expect(await rulesOf(importing('typeorm-naming', 'naming'), 'src/users/controller.ts')).toEqual([]);
});

test('the rule takes the places that it knows, and no other', () => {
  const plugins = { orbel: { rules: { storage: storageRule } } };
  const check = () =>
    new Linter().verify('', { plugins, rules: { 'orbel/storage': ['error', { root: '/', place: 'kitchen' }] } });

  expect(check).toThrow('kitchen');
});
