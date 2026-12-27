import { expect, test } from 'bun:test';

import { Files, type Role } from '../../src/eslint/roles.ts';

const files = new Files('/api');

test.each<[string, Role]>([
  ['bootstrap/app.ts', 'entry'],
  ['bootstrap/middleware/audit.ts', 'entry'],
  ['src/users/routes.ts', 'entry'],
  ['src/users/user.routes.ts', 'entry'],
  ['src/users/user.module.ts', 'entry'],
  ['src/users/user.webhooks.ts', 'entry'],
  ['src/users/jobs.ts', 'entry'],
  ['src/users/receipt.job.ts', 'entry'],
  ['src/orders/infrastructure/order.jobs.ts', 'entry'],
  ['src/orders/interfaces/routes.ts', 'entry'],
  ['src/orders/interfaces/late/order.routes.ts', 'entry'],
  ['src/orders/interfaces/order.controller.ts', 'interfaces'],
  ['src/users/user.controller.ts', 'interfaces'],
  ['src/users/params.ts', 'interfaces'],
  ['src/users/user.response.ts', 'interfaces'],
  ['src/orders/domain/order.ts', 'domain'],
  ['src/orders/application/service.ts', 'application'],
  ['src/orders/infrastructure/sql-orders.ts', 'infrastructure'],
  ['src/users/user.service.ts', 'service'],
  ['src/users/user.ts', 'free'],
  ['src/users/myroutes.ts', 'free'],
  ['src/users/queries/service.ts', 'free'],
  ['src/clock.ts', 'free'],
  ['database/seeds/users.ts', 'free'],
  ['node_modules/pg/src/users/service.ts', 'outside'],
  ['../core/src/data/storage.ts', 'outside'],
])('%s is %s', (path, role) => {
  expect(files.roleOf(`/api/${path}`)).toBe(role);
});

test('a domain is a folder of src/', () => {
  expect(files.domainOf('/api/src/users/queries/late.ts')).toBe('users');
  expect(files.domainOf('/api/src/clock.ts')).toBeUndefined();
  expect(files.domainOf('/other/src/users/late.ts')).toBeUndefined();
});
