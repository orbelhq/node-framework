import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'bun:test';

import { project } from '../../src/eslint/project.ts';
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
  const refused = ['src/users/controller.ts', 'src/users/user.controller.ts', 'src/orders/http/controller.ts'];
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
  'src/orders/http/routes.ts',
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

test.each(['domain', 'application', 'infrastructure', 'http'])(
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
  'src/orders/http/controller.ts',
  'src/orders/http/reads/list.ts',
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
  expect(await rulesOf(code, 'src/orders/http/controller.ts')).toEqual(['no-restricted-imports']);
});

const uses = [
  "app.storage.table('users', User)",
  'app.storage.queries',
  "app.storage.replica.table('users', User)",
  'app.storage.transaction(work)',
  'app.database.queries',
  'app.database.connection(work)',
  "storage.table('users', User)",
  "this.#storage.table('users', User)",
];

test.each(uses)('the entry of a domain never does %s', async (use) => {
  const fields = ['#storage = 1', 'kept = this.#storage', `all = (): unknown => ${use}`];
  const code = `export class Users {\n${fields.map((field) => `readonly ${field};`).join('\n')}\n}`;
  const refused = ['src/users/routes.ts', 'src/users/user.controller.ts', 'src/orders/order.module.ts'];
  const bootstrap = ['app.ts', 'routes.ts', 'middleware/audit.ts'].map((file) => `bootstrap/${file}`);
  const entries = [...refused, 'src/orders/http/routes.ts', ...bootstrap];
  const accepted = ['src/users/user.service.ts', 'src/orders/infrastructure/sql-orders.ts'];

  expect(await Promise.all(entries.map((file) => rulesOf(code, file)))).toEqual(
    entries.map(() => ['no-restricted-syntax']),
  );
  expect(await Promise.all(accepted.map((file) => rulesOf(code, file)))).toEqual(accepted.map(() => []));
});

test.each(['const { queries } = app.database;', 'const { table: open } = storage;'])(
  'the entry of a domain never takes the storage apart: %s',
  async (code) => {
    expect(await rulesOf(code, 'src/users/routes.ts')).toContain('no-restricted-syntax');
  },
);

test('the entry of a domain hands the storage over', async () => {
  const code = `const { storage } = app;
export const users = [new Users(app.storage), new Reports(app.storage.replica), new Orders(storage, app.database)];`;

  for (const file of ['src/users/routes.ts', 'src/orders/order.module.ts', 'bootstrap/app.ts']) {
    expect(await rulesOf(code, file)).toEqual([]);
  }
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

test('beside the layers, the service opens no table', async () => {
  const code = "export const orders = (storage: Storage): unknown => storage.table('orders', Order);";

  expect(await layeredRules(code, 'order.service.ts')).toEqual(['no-restricted-syntax']);
  expect(await layeredRules(code, 'infrastructure/sql-orders.ts')).toEqual([]);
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
