import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { guard } from '../../src/console/guard.ts';
import { runProcess } from '../../src/console/processes.ts';
import { projectWith } from './sources.ts';

// Written in two parts: the guard of this repository reads this file too.
const written = (...parts: readonly string[]): string => parts.join('');

const clean = {
  'src/main.ts': "import { api } from '../bootstrap/app.ts';",
  'bootstrap/app.ts': "import { paymentsWebhooks } from '../src/payments/webhooks.ts';",
  'src/payments/webhooks.ts': '',
  'src/users/routes.ts': "import { users } from './service.ts';",
  'src/users/service.ts': '',
  'src/orders/module.ts': "import { Order } from './domain/order.ts';",
  'src/orders/domain/order.ts': '',
  'tests/feature/users.test.ts': "test('shows a user', show);",
  '.ai/skills/orbel-data/SKILL.md': '',
  'README.md': written('`eslint', '-disable` is refused.'),
};

test('a project in order passes', () => {
  expect(guard(projectWith(clean))).toEqual({ code: 0, output: '' });
});

test('a file of a role has its name alone, or after that of the model', () => {
  const named = {
    ...clean,
    'src/users/user.routes.ts': "import { users } from './user.service.ts';",
    'src/users/user.service.ts': '',
    'src/orders/order.module.ts': "import { orders } from './interfaces/order.routes.ts';",
    'src/orders/order.webhooks.ts': '',
    'bootstrap/app.ts': `${clean['bootstrap/app.ts']}\nimport { sent } from '../src/orders/order.webhooks.ts';`,
    'src/orders/interfaces/order.routes.ts': '',
  };

  expect(guard(projectWith(named))).toEqual({ code: 0, output: '' });
});

test.each([
  'src/users/jobs.ts',
  'src/users/welcome.job.ts',
  'src/orders/infrastructure/receipt.job.ts',
  'src/orders/infrastructure/order.jobs.ts',
])('a job has its file beside the routes, or in the infrastructure of a domain in layers: %s', (path) => {
  const [, domain = '', ...file] = path.split('/');
  const root = domain === 'users' ? 'src/users/routes.ts' : 'src/orders/module.ts';
  const declared = { ...clean, [path]: '', [root]: `${clean[root]}\nimport { sent } from './${file.join('/')}';` };

  expect(guard(projectWith(declared))).toEqual({ code: 0, output: '' });
});

test.each(['src/orders/service.ts', 'src/orders/order.service.ts'])(
  'a domain in layers that another one calls has %s',
  (path) => {
    const calls = `import { orders } from '../orders/${path.slice('src/orders/'.length)}';`;
    const called = {
      ...clean,
      [path]: "import { Order } from './domain/order.ts';",
      'src/users/service.ts': calls,
    };

    expect(guard(projectWith(called))).toEqual({ code: 0, output: '' });
  },
);

test.each([
  ['src/users/service.ts', written('// eslint', '-disable-next-line'), 'A directive quiets a check'],
  ['src/users/service.ts', written('/* es', 'lint complexity: 0 */'), 'A directive quiets a check'],
  ['src/users/service.ts', written('// biome', '-ignore lint'), 'A directive quiets a check'],
  ['src/users/service.ts', written('// @ts', '-expect-error'), 'A directive quiets a check'],
  ['src/users/service.ts', written('/* node:coverage', ' ignore next */'), 'A directive quiets a check'],
  ['tests/feature/users.test.ts', written('test.sk', "ip('later', show);"), 'Every test runs and passes'],
])('%s with %s is refused, with its line', (path, line, message) => {
  const { code, output } = guard(projectWith({ ...clean, [path]: `\n${line}\n` }));

  expect(code).toBe(1);
  expect(output).toBe(`${output.split('\n')[0] ?? ''}\n${path}:2:${line}\n`);
  expect(output).toStartWith(message);
});

test.each([
  ['eslint.config.js', 'One configuration of each tool'],
  ['tests/tsconfig.json', 'One configuration of each tool'],
  ['.prettierignore', 'One configuration of each tool'],
  ['database/helpers.sql', 'A file or folder has a vague name'],
  ['src/users/interfaces/v1/routes.ts', 'A domain is a folder of src/'],
  ['src/orders/http/order.routes.ts', 'A domain is a folder of src/'],
  ['src/users/user.handler.ts', 'A domain is a folder of src/'],
  ['src/orders/application/receipt.job.ts', 'A domain is a folder of src/'],
  ['src/users/UserService.ts', 'A domain is a folder of src/'],
  ['src/users/Notes.md', 'A domain is a folder of src/'],
  ['src/orders/params.ts', 'A domain is flat or in layers'],
  ['src/orders/receipt.job.ts', 'A domain is flat or in layers'],
  ['src/orders/order.controller.ts', 'A domain is flat or in layers'],
  ['bootstrap/routes.ts', 'Nothing imports these files'],
  ['src/users/webhooks.ts', 'Nothing imports these files'],
  ['bootstrap/routes.test.ts', 'Every test is in tests/'],
  ['src/users/response.ts', 'Nothing imports these files'],
  ['database/seeds/users.ts', 'No test runs these seeds'],
])('%s is refused', (path, message) => {
  const { code, output } = guard(projectWith({ ...clean, [path]: '' }));

  expect(code).toBe(1);
  expect(output).toContain(message);
  expect(output).toContain(`\n${path}\n`);
});

test('the seeds of the folder need a test that runs them, and no list', () => {
  const test = { 'tests/feature/seeds.test.ts': 'await app.seed();' };
  const seeded = { ...clean, 'database/seeds/0001_users.ts': '', ...test };
  const routes = `${clean['bootstrap/app.ts']}\napp.seeds(...seeds);`;

  expect(guard(projectWith(seeded))).toEqual({ code: 0, output: '' });
  expect(guard(projectWith({ ...seeded, 'bootstrap/app.ts': routes })).output).toStartWith('No test runs these seeds');
});

test('a setting that checks less is refused', () => {
  const { code, output } = guard(projectWith({ ...clean, '.prettierrc.json': '{}' }));

  expect(code).toBe(1);
  expect(output).toStartWith('A setting of a check was loosened');
});

test('a file that was deleted and not staged is not read', () => {
  const root = projectWith({ ...clean, 'src/users/response.ts': '' });

  runProcess(root, ['git', 'add', '.'], 'pipe');
  rmSync(join(root, 'src/users/response.ts'));

  expect(guard(root).code).toBe(0);
});

test('a folder that Git does not know is refused', () => {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));
  const refused = runProcess(folder, ['git', 'ls-files'], 'pipe');

  // Git speaks the language of the computer.
  expect(refused.code).not.toBe(0);
  expect(guard(folder)).toEqual(refused);
});
