import { resolve } from 'node:path';
import { expect, test } from 'bun:test';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

import { project } from '../../src/eslint/project.ts';

// Type-aware rules need files on disk: the snippets below are linted with every other rule of the configuration.
const linter = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    ...project(resolve('.')),
    tseslint.configs.disableTypeChecked,
    { languageOptions: { parserOptions: { projectService: false } } },
  ],
});

async function rulesOf(code: string, filePath: string): Promise<(string | null)[]> {
  const [result] = await linter.lintText(`${code}\n`, { filePath });

  return result?.messages.map(({ ruleId }) => ruleId) ?? [];
}

function importing(path: string, name: string): string {
  return `import { ${name} } from '${path}';\nexport const used = ${name};`;
}

test.each([
  ['src/users/routes.ts', './controller.ts', 'UserController'],
  ['src/users/routes.ts', './service.ts', 'UserService'],
  ['src/users/routes.ts', '@orbel/framework', 'route'],
  ['src/users/controller.ts', '@orbel/framework/store', 'Page'],
  ['src/users/controller.ts', './response.ts', 'UserResponse'],
  ['src/users/service.ts', '@orbel/framework/store', 'Storage'],
  ['src/users/service.ts', './params.ts', 'CreateParams'],
  ['src/orders/service.ts', '../users/service.ts', 'UserService'],
  ['src/users/user.ts', '@orbel/framework/domain', 'RefusedError'],
  ['routes/api.ts', '../src/users/routes.ts', 'usersRoutes'],
  ['routes/api.ts', '../database/seeds/users.ts', 'seedUsers'],
  ['database/seeds/users.ts', '../../src/users/service.ts', 'UserService'],
  ['tests/feature/users.test.ts', '../../src/users/service.ts', 'UserService'],
])('%s may use %s', async (file, path, name) => {
  expect(await rulesOf(importing(path, name), file)).toEqual([]);
});

test.each([
  ['src/users/routes.ts', '@orbel/framework/store', 'Storage'],
  ['src/users/controller.ts', '@orbel/framework/store', 'Table'],
  ['src/users/controller.ts', './routes.ts', 'usersRoutes'],
  ['src/users/service.ts', '@orbel/framework', 'Problem'],
  ['src/users/service.ts', './response.ts', 'UserResponse'],
  ['src/users/service.ts', 'node:http', 'request'],
  ['src/users/params.ts', './service.ts', 'UserService'],
  ['src/users/response.ts', '@orbel/framework/store', 'Table'],
  ['src/users/user.ts', './service.ts', 'UserService'],
  ['src/users/user.ts', './params.ts', 'CreateParams'],
  ['src/orders/service.ts', '../users/controller.ts', 'UserController'],
  ['src/orders/controller.ts', '../users/response.ts', 'UserResponse'],
  ['routes/api.ts', '../src/users/service.ts', 'UserService'],
  ['database/seeds/users.ts', '../../src/users/controller.ts', 'UserController'],
  ['src/main.ts', 'bun', 'serve'],
])('%s never uses %s', async (file, path, name) => {
  expect(await rulesOf(importing(path, name), file)).toEqual(['no-restricted-imports']);
});

test('only the routes and the controller know the types of HTTP', async () => {
  const code = 'export const answer = () => new Response();';

  expect(await rulesOf(code, 'src/users/service.ts')).toEqual(['no-restricted-globals']);
  expect(await rulesOf(code, 'src/users/controller.ts')).toEqual([]);
});
