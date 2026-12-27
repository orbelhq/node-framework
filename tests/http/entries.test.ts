import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { entriesIn, type EntryRole } from '../../src/http/entries.ts';
import { entry, jobs, sourceWith } from './sources.ts';

function read(role: EntryRole, code: string): Promise<unknown> {
  return entriesIn(join(sourceWith({ 'file.ts': code }), 'file.ts'), role);
}

test.each<readonly [EntryRole, string, object]>([
  ['routes', entry('usersRoutes', '/users'), { kind: 'Routes', version: 1, name: 'usersRoutes' }],
  ['routes', entry('usersRoutesV12', '/users'), { kind: 'Routes', version: 12, name: 'usersRoutesV12' }],
  ['module', entry('ordersModuleV2', '/orders'), { kind: 'Module', version: 2, name: 'ordersModuleV2' }],
  ['module', jobs('ordersJobs'), { kind: 'Jobs', version: 1, name: 'ordersJobs' }],
  ['jobs', `${jobs('usersJobs')}export const queue = 'mail';`, { kind: 'Jobs', version: 1, name: 'usersJobs' }],
])('%s: %s', async (role, code, found) => {
  expect(await read(role, code)).toEqual([expect.objectContaining(found)]);
});

test.each<readonly [EntryRole, string]>([
  ['routes', 'usersRoute'],
  ['routes', 'usersRoutesv2'],
  ['routes', 'usersV2Routes2'],
  ['routes', 'usersV2Routes'],
  ['module', 'ordersV12Module'],
  ['routes', 'usersRoutesV1'],
  ['routes', 'Routes'],
  ['routes', 'usersModule'],
  ['routes', 'default'],
  ['module', 'ordersRoutes'],
  ['module', 'ordersJobsV2'],
  ['jobs', 'sendReceipt'],
])('%s: a function %s is refused', async (role, name) => {
  const code = jobs('given').replace('export ', '');

  await expect(read(role, `${code}export { given as ${name} };`)).rejects.toThrow(
    `exports ${name}, that Orbel does not serve: name it`,
  );
});

test('a file without a function is refused', async () => {
  await expect(read('routes', 'export const path = 1;')).rejects.toThrow('exports no function that Orbel serves');
});
