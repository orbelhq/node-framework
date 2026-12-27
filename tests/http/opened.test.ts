import { expect, test } from 'bun:test';

import type { Domain } from '../../src/http/domains.ts';
import { App } from '../../src/http/index.ts';
import { OpenedDomains } from '../../src/http/opened.ts';
import { Versions } from '../../src/http/version.ts';
import { testConfig } from '../../src/testing/index.ts';
import { routesAt } from './sources.ts';

const app = new App(testConfig());
const calls: string[] = [];

function given(name: string, version: number): Domain['entries'][number] {
  const give = (): unknown => {
    calls.push(name);

    return routesAt(`/${name}`);
  };

  return { kind: 'Routes', version, name, give: give as Domain['entries'][number]['give'] };
}

const users = { name: 'users', entries: [given('first', 1), given('third', 3)], jobs: [given('jobs', 1)] };

function pathsIn(opened: OpenedDomains, version: number): readonly unknown[] {
  return opened
    .routesOf(version)
    .flat(2)
    .map((route) => ('path' in route ? route.path : undefined));
}

test('each entry is called once, and answers until the next one', () => {
  const versions = new Versions();

  versions.openTo(4);

  const opened = new OpenedDomains(app, [users], versions);

  expect([1, 2, 3, 4].map((version) => pathsIn(opened, version))).toEqual([
    ['/first'],
    ['/first'],
    ['/third'],
    ['/third'],
  ]);
  expect(calls.splice(0)).toEqual(['first', 'third']);
  expect(opened.jobs).toHaveLength(1);
});

test('an entry whose version is not open is not called, and is named', () => {
  const opened = new OpenedDomains(app, [users], new Versions());

  expect(opened.pending).toEqual(['users.third']);
  expect(calls.splice(0)).toEqual(['first']);
});

test('a line for a version that is not open is refused, unless there is no domain', () => {
  const versions = new Versions();
  const open = (domains: readonly Domain[]) => () => new OpenedDomains(app, domains, versions);

  versions.name(3);

  expect(open([users])).toThrow('open it with app.versions(3)');
  expect(open([])).not.toThrow();
});
