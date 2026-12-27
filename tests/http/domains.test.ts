import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import { App, serveDomains } from '../../src/http/index.ts';
import { readDomains } from '../../src/http/domains.ts';
import { testConfig } from '../../src/testing/index.ts';
import { entry, jobs, sourceWith } from './sources.ts';

interface Case {
  readonly name: string;
  readonly opened: number;
  readonly domains: Readonly<Record<string, readonly string[]>>;
  readonly served?: Readonly<Record<string, readonly string[]>>;
  readonly pending?: readonly string[];
  readonly refused?: true;
}

const { cases } = JSON.parse(readFileSync(join(import.meta.dirname, 'domains.json'), 'utf8')) as {
  readonly cases: readonly Case[];
};

/** `routes:2` of `users` is the function `usersRoutesV2`, in a file of its own: `one.routes.ts`. */
function fileOf(domain: string, written: string, index: number): readonly [path: string, code: string] {
  const [role = '', version] = written.split(':');

  if (version === undefined) {
    return [`${domain}/${role}.ts`, 'export const answer = 1;'];
  }

  const kind = role.replace(/^./, (letter) => letter.toUpperCase());
  const suffix = /^\d+$/.test(version) ? `V${version}` : version;
  const name = `${domain}${kind}${version === '1' ? '' : suffix}`;

  return [`${domain}/f${String(index)}.${role}.ts`, entry(name, `/${domain}/${role}/${version}`)];
}

function sourceOf({ domains }: Case): string {
  const files = Object.entries(domains).flatMap(([domain, entries]) =>
    entries.map((written, index) => fileOf(domain, written, index)),
  );

  return sourceWith(Object.fromEntries(files));
}

async function serve(source: string, opened = 1): Promise<App> {
  const app = new App(testConfig()).versions(opened);

  await serveDomains(app, source);

  return app;
}

/** What a version serves, as the cases write it: `/v2/users/routes/1` is `users routes:1`. */
function servedIn({ endpoints }: App, version: string): readonly string[] {
  return endpoints
    .map(({ path }) => path.split('/').slice(1))
    .filter(([prefix]) => prefix === `v${version}`)
    .map(([, domain, role, written]) => [domain, [role, written].join(':')].join(' '));
}

function pendingOf(names: readonly string[] = []): readonly string[] {
  return names.map((name) => name.replace(/^(\w+) routes:(\d+)$/, '$1.$1RoutesV$2'));
}

test.each(cases.filter(({ refused }) => refused !== true))('$name', async (one) => {
  const app = await serve(sourceOf(one), one.opened);
  const versions = Object.keys(one.served ?? {});

  expect(Object.fromEntries(versions.map((version) => [version, servedIn(app, version)]))).toEqual({ ...one.served });
  expect(app.endpoints).toHaveLength(Object.values(one.served ?? {}).flat().length);
  expect(app.pending).toEqual(pendingOf(one.pending));
});

test.each(cases.filter(({ refused }) => refused === true))('$name', async (one) => {
  await expect(serve(sourceOf(one), one.opened)).rejects.toThrow(TypeError);
});

const users = entry('usersRoutes', '/users');

test.each<readonly [Readonly<Record<string, string>>, string]>([
  [{ 'users/user.route.ts': users, 'users/user.controller.ts': '' }, 'user.controller.ts answers nobody: export'],
  [{ 'orders/interfaces/order.routes.ts': users }, 'order.routes.ts answers nobody'],
  [
    { 'orders/order.module.ts': jobs('ordersJobs'), 'orders/interfaces/order.controller.ts': '' },
    'order.controller.ts answers nobody',
  ],
  [{ 'user.routes.ts': users }, 'user.routes.ts is in no domain'],
])('%j is refused', async (files, message) => {
  await expect(readDomains(sourceWith(files))).rejects.toThrow(message);
});

test('a folder that is missing is refused', async () => {
  await expect(readDomains('nowhere')).rejects.toThrow('There is no folder nowhere');
});

test('a domain that only has webhooks needs no entry: bootstrap/ serves them', async () => {
  const source = sourceWith({ 'payments/payment.webhooks.ts': '', 'payments/payment.controller.ts': '' });

  expect(await readDomains(source)).toEqual([{ name: 'payments', entries: [], jobs: [] }]);
});

test('a domain in layers may have jobs only, that its module gives', async () => {
  const source = sourceWith({
    'reports/report.module.ts': jobs('reportsJobs'),
    'reports/infrastructure/report.jobs.ts': '',
  });

  expect(await readDomains(source)).toMatchObject([{ entries: [], jobs: [{ name: 'reportsJobs' }] }]);
});

test('the JavaScript of a project is served as its TypeScript', async () => {
  const app = await serve(sourceWith({ 'users/user.routes.js': users }));

  expect((await app.fetch(new Request('http://localhost/v1/users'))).status).toBe(200);
});

test('the jobs are those of the module, or else of their own file', async () => {
  const source = sourceWith({
    'orders/order.module.ts': `${entry('ordersModule', '/orders')}export const ordersJobs = giving([]);`,
    'orders/order.jobs.ts': jobs('otherJobs'),
    'users/user.jobs.ts': jobs('usersJobs'),
  });

  expect((await readDomains(source)).map((domain) => domain.jobs.map(({ name }) => name))).toEqual([
    ['ordersJobs'],
    ['usersJobs'],
  ]);
});
