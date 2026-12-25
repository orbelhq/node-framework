import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'bun:test';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

import { project } from '../../src/eslint/project.ts';

// Type-aware rules need files on disk: the snippets below are linted with every other rule of the configuration.
function linterOf(root: string): ESLint {
  return new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      ...project(root),
      tseslint.configs.disableTypeChecked,
      { languageOptions: { parserOptions: { projectService: false } } },
    ],
  });
}

const linter = linterOf(resolve('.'));

async function rulesOf(code: string, filePath: string, eslint = linter): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });

  return result?.messages.map(({ ruleId }) => ruleId) ?? [];
}

function importing(path: string, name: string): string {
  return `import { ${name} } from '${path}';\nexport const used = ${name};`;
}

/** The path of a role with the name of its model, as a new project writes it: `src/users/user.service.ts`. */
function named(path: string): string {
  return path === 'bootstrap/routes.ts'
    ? path
    : path.replace(/\/(controller|module|params|response|routes|service)\.ts$/, '/user.$1.ts');
}

test.each([
  ['src/users/routes.ts', './controller.ts', 'UserController'],
  ['src/users/routes.ts', './service.ts', 'UserService'],
  ['src/users/routes.ts', '@orbel/framework', 'route'],
  ['src/users/controller.ts', '@orbel/framework/data', 'Page'],
  ['src/users/controller.ts', './response.ts', 'UserResponse'],
  ['src/users/service.ts', '@orbel/framework/data', 'Storage'],
  ['src/users/service.ts', './params.ts', 'CreateUserParams'],
  ['src/orders/service.ts', '../users/service.ts', 'UserService'],
  ['src/users/user.ts', '@orbel/framework/domain', 'RefusedError'],
  ['src/orders/service.ts', '../users/params.ts', 'CreateUserParams'],
  ['src/orders/domain/order.ts', './line.ts', 'OrderLine'],
  ['src/orders/domain/rules/total.ts', '../order.ts', 'Order'],
  ['src/orders/application/reads/list-orders.ts', '../../domain/order.ts', 'Order'],
  ['src/orders/application/place-order.ts', '../domain/order.ts', 'Order'],
  ['src/orders/application/place-order.ts', '../../users/service.ts', 'UserService'],
  ['src/orders/infrastructure/sql-orders.ts', '@orbel/framework/data', 'Storage'],
  ['src/orders/infrastructure/sql-orders.ts', '../domain/order.ts', 'Order'],
  ['src/orders/http/controller.ts', '../application/place-order.ts', 'PlaceOrder'],
  ['src/orders/http/controller.ts', '@orbel/framework', 'created'],
  ['src/orders/module.ts', './infrastructure/sql-orders.ts', 'SqlOrders'],
  ['src/orders/module.ts', './http/routes.ts', 'ordersRoutes'],
  ['src/orders/module.ts', '../users/service.ts', 'UserService'],
  ['bootstrap/app.ts', '@orbel/framework', 'App'],
  ['bootstrap/app.ts', '../src/users/user.ts', 'UserDeactivated'],
  ['bootstrap/middleware/audit.ts', '@orbel/framework', 'Response'],
  ['bootstrap/routes.ts', './app.ts', 'createApp'],
  ['bootstrap/routes.ts', '../src/users/routes.ts', 'usersRoutes'],
  ['bootstrap/routes.ts', '../src/orders/module.ts', 'ordersModule'],
  ['bootstrap/routes.ts', '../database/seeds/users.ts', 'seedUsers'],
  ['database/seeds/users.ts', '../../src/users/service.ts', 'UserService'],
  ['tests/feature/users.test.ts', '../../src/users/service.ts', 'UserService'],
])('%s may use %s', async (file, path, name) => {
  expect(await rulesOf(importing(path, name), file)).toEqual([]);
  expect(await rulesOf(importing(named(path), name), named(file))).toEqual([]);
});

test.each([
  ['src/users/routes.ts', '@orbel/framework/data', 'Storage'],
  ['src/users/controller.ts', '@orbel/framework/data', 'Table'],
  ['src/users/controller.ts', './routes.ts', 'usersRoutes'],
  ['src/users/service.ts', '@orbel/framework', 'Problem'],
  ['src/users/service.ts', './response.ts', 'UserResponse'],
  ['src/users/service.ts', 'node:http', 'request'],
  ['src/users/params.ts', './service.ts', 'UserService'],
  ['src/users/response.ts', '@orbel/framework/data', 'Table'],
  ['src/users/user.ts', './service.ts', 'UserService'],
  ['src/users/user.ts', './params.ts', 'CreateUserParams'],
  ['src/orders/service.ts', '../users/controller.ts', 'UserController'],
  ['src/orders/controller.ts', '../users/response.ts', 'UserResponse'],
  ['src/users/service.ts', '../orders/http/response.ts', 'OrderResponse'],
  ['src/users/service.ts', '../orders/infrastructure/sql-orders.ts', 'SqlOrders'],
  ['src/orders/domain/order.ts', '@orbel/framework/domain', 'RefusedError'],
  ['src/orders/domain/order.ts', 'zod', 'z'],
  ['src/orders/domain/rules/total.ts', '../../application/place-order.ts', 'PlaceOrder'],
  ['src/orders/domain/rules/total.ts', 'zod', 'z'],
  ['src/orders/application/reads/list-orders.ts', '../../infrastructure/sql-orders.ts', 'SqlOrders'],
  ['src/orders/http/reads/list.ts', '../../infrastructure/sql-orders.ts', 'SqlOrders'],
  ['src/orders/domain/order.ts', 'node:fs', 'readFileSync'],
  ['src/orders/domain/order.ts', '../application/place-order.ts', 'PlaceOrder'],
  ['src/orders/application/place-order.ts', '../infrastructure/sql-orders.ts', 'SqlOrders'],
  ['src/orders/application/place-order.ts', '../http/params.ts', 'PlaceOrderParams'],
  ['src/orders/application/place-order.ts', '../module.ts', 'ordersModule'],
  ['src/orders/application/place-order.ts', '@orbel/framework/data', 'Storage'],
  ['src/orders/application/place-order.ts', '@orbel/framework', 'Problem'],
  ['src/orders/application/place-order.ts', 'node:fs/promises', 'readFile'],
  ['src/orders/application/place-order.ts', 'node:os', 'hostname'],
  ['src/orders/application/place-order.ts', 'node:child_process', 'spawn'],
  ['src/orders/infrastructure/sql-orders.ts', '../http/response.ts', 'OrderResponse'],
  ['src/orders/http/controller.ts', '../infrastructure/sql-orders.ts', 'SqlOrders'],
  ['src/orders/http/controller.ts', '@orbel/framework/data', 'Storage'],
  ['src/orders/http/controller.ts', '../../users/controller.ts', 'UserController'],
  ['src/orders/module.ts', '../users/routes.ts', 'usersRoutes'],
  ['bootstrap/app.ts', '../src/users/controller.ts', 'UserController'],
  ['bootstrap/middleware/audit.ts', '@orbel/framework/data', 'Storage'],
  ['bootstrap/middleware/audit.ts', '../../src/users/service.ts', 'UserService'],
  ['bootstrap/routes.ts', '../src/users/service.ts', 'UserService'],
  ['bootstrap/routes.ts', '../src/orders/http/routes.ts', 'ordersRoutes'],
  ['bootstrap/routes.ts', '@orbel/framework/data', 'Storage'],
  ['database/seeds/users.ts', '../../src/users/controller.ts', 'UserController'],
  ['src/main.ts', 'bun', 'serve'],
])('%s never uses %s', async (file, path, name) => {
  expect(await rulesOf(importing(path, name), file)).toEqual(['no-restricted-imports']);
  expect(await rulesOf(importing(named(path), name), named(file))).toEqual(['no-restricted-imports']);
});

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
    const eslint = linterOf(root);
    const code = importing('objection', 'Model');
    const beside = ['order.service.ts', 'order.table.ts', 'order.ts', 'module.ts', 'queries/late-orders.ts'];

    mkdirSync(join(root, 'src/orders', layer), { recursive: true });

    const layered = linterOf(root);
    const rules = (files: readonly string[], of: ESLint) => Promise.all(files.map((file) => rulesOf(code, file, of)));
    const orders = beside.map((file) => `src/orders/${file}`);

    expect(await rules(orders, layered)).toEqual(orders.map(() => ['no-restricted-imports']));
    expect(await rules(['src/orders/infrastructure/sql-orders.ts', 'src/users/user.service.ts'], layered)).toEqual([
      [],
      [],
    ]);
    expect(await rules(['src/orders/order.service.ts'], eslint)).toEqual([[]]);
  },
);

test('a package whose name starts as that of an ORM is not one', async () => {
  expect(await rulesOf(importing('typeorm-naming', 'naming'), 'src/users/controller.ts')).toEqual([]);
});

// The healthy paths above pass: a detour is refused in every layer, however it is written.
test.each([
  ['src/orders/domain/order.ts', './../http/response.ts'],
  ['src/orders/domain/order.ts', './/../http/response.ts'],
  ['src/orders/domain/order.ts', './lines/../../http/response.ts'],
  ['src/orders/application/place-order.ts', './../infrastructure/sql-orders.ts'],
  ['src/orders/infrastructure/sql-orders.ts', '.././http/response.ts'],
  ['src/orders/http/controller.ts', '../http/../infrastructure/sql-orders.ts'],
  ['src/users/service.ts', './../users/response.ts'],
  ['src/users/service.ts', '././response.ts'],
  ['bootstrap/routes.ts', './../src/users/service.ts'],
  ['src/orders/application/place-order.ts', '../../../../shop/src/orders/http/response.ts'],
  ['bootstrap/routes.ts', '/srv/shop/src/users/service.ts'],
])('%s never hides where %s goes', async (file, path) => {
  expect(await rulesOf(importing(path, 'hidden'), file)).toContain('no-restricted-imports');
});

test.each(["globalThis.fetch('/')", "globalThis['fetch']('/')", 'global.process', 'globalThis'])(
  'a pure domain never uses %s',
  async (code) => {
    expect(await rulesOf(`export const hidden = (): unknown => ${code};`, 'src/orders/domain/order.ts')).toContain(
      'no-restricted-globals',
    );
  },
);

test.each([
  'export const answer = () => new globalThis.Response();',
  'const { Response: Answer } = globalThis;\nexport const answer = () => new Answer();',
  'const everything = global;\nexport const answer = () => new everything.Response();',
])('the global object gives no layer what its name does not: %s', async (code) => {
  expect(await rulesOf(code, 'src/users/service.ts')).toEqual(['no-restricted-globals']);
  expect(await rulesOf(code, 'src/users/controller.ts')).toEqual([]);
});

test.each(['config/settings.ts', 'lib/users/user.ts', 'bootstrap/shared/clock.ts'])(
  '%s is out of the folders of a project',
  async (file) => {
    expect(await rulesOf('export const limit = 3;', file)).toEqual(['no-restricted-syntax']);
  },
);

test('only the routes and the controller know the types of HTTP', async () => {
  const code = 'export const answer = () => new Response();';

  expect(await rulesOf(code, 'src/users/service.ts')).toEqual(['no-restricted-globals']);
  expect(await rulesOf(code, 'src/users/controller.ts')).toEqual([]);
});

test('the domain and its use cases reach neither HTTP, the network nor the process', async () => {
  const globals = 'no-restricted-globals';
  const code = "export const paid = (): unknown => [fetch('/'), process.pid, new Request('/')];";

  expect(await rulesOf(code, 'src/orders/domain/order.ts')).toEqual([globals, globals, globals]);
  expect(await rulesOf(code, 'src/orders/application/place-order.ts')).toEqual([globals, globals, globals]);
  expect(await rulesOf(code, 'src/orders/infrastructure/payments.ts')).toEqual([]);
});

test.each([
  'service.ts',
  'order.service.ts',
  'order.controller.ts',
  'application/place-order.ts',
  'http/controller.ts',
])('the requests share src/orders/%s, whose fields are readonly', async (file) => {
  const code = 'export class Orders {\n  count = 0;\n  readonly limit = 3;\n}';

  expect(await rulesOf(code, `src/orders/${file}`)).toEqual(['no-restricted-syntax']);
  expect(await rulesOf('export const userData = 1;', `src/orders/${file}`)).toEqual(['no-restricted-syntax']);
});

test('the JavaScript that a build writes is left out', async () => {
  expect(await linter.isPathIgnored('dist/src/main.js')).toBe(true);
  expect(await linter.isPathIgnored('src/main.ts')).toBe(false);
});
