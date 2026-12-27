import { expect, test } from 'bun:test';
import { z } from 'zod';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { App } from '../../src/http/index.ts';
import { route, type RouteList } from '../../src/routing/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { entry, sourceWith } from '../http/sources.ts';
import type { Call, Output } from '../../src/console/command.ts';
import { frameworkVersion, inspectCommands } from '../../src/console/inspect.ts';

const User = z.object({ id: z.int() });
const show = ({ params }: { readonly params: { readonly id: number } }): { readonly id: number } => params;

function v2(): RouteList {
  return [
    route
      .get('/users/{id:int}')
      .summary('Show a user')
      .query(z.object({ sort: z.int() }))
      .returns(User)
      .handle(show),
    route
      .post('/users')
      .body(User)
      .handle(() => undefined),
  ];
}

function build(): App {
  const app = new App(testConfig({ name: 'Shop' }));

  app.version(2, v2);

  return app;
}

async function run(name: string, given: Partial<Call> = {}): Promise<Partial<Output>> {
  const command = inspectCommands.find((known) => known.name === name);

  return {
    ...(await command?.run({
      root: '.',
      source: import.meta.dirname,
      input: process.stdin,
      build,
      options: {},
      words: [],
      print: () => undefined,
      ...given,
    })),
  };
}

test('about shows the versions and the settings', async () => {
  const { value, text } = await run('about');

  expect(value).toEqual({
    orbel: frameworkVersion(),
    node: process.versions.node,
    environment: 'production',
    debug: false,
    database: 'sqlite',
    routes: 2,
  });
  expect(text).toContain('environment  production\ndebug        false\n');
});

test('routes shows each route, with its input for a program', async () => {
  const { value, text } = await run('routes');

  expect(text?.split('\n').slice(0, 2)).toEqual([
    'METHOD  PATH                VERSION  HANDLER  SUMMARY',
    'GET     /v2/users/{id:int}  2        show     Show a user',
  ]);
  expect(value).toMatchObject({
    routes: [
      {
        method: 'GET',
        version: 2,
        handler: 'show',
        tool: false,
        input: { type: 'object', required: ['id', 'sort'] },
      },
      { method: 'POST', summary: '', input: { type: 'object' } },
    ],
  });
});

test('routes names the entries whose version is not open', async () => {
  const source = sourceWith({
    'users/user.routes.ts': `${entry('usersRoutes', '/users')}export const usersRoutesV2 = giving([]);`,
  });
  const { value, text } = await run('routes', { source, build: () => new App(testConfig()) });

  expect(value).toMatchObject({ routes: [{ path: '/v1/users' }], pending: ['users.usersRoutesV2'] });
  expect(text).toEndWith('\nNot served, as its version is not open: users.usersRoutesV2');
});

test('openapi prints the document', async () => {
  const { value, text } = await run('openapi');

  expect(value).toMatchObject({ info: { title: 'Shop' }, paths: { '/v2/users/{id}': {} } });
  expect(JSON.parse(String(text))).toEqual(value);
});

test('openapi writes the document in a file of the project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  expect(await run('openapi', { options: { output: 'openapi.json' }, root })).toEqual({
    value: { written: 'openapi.json' },
    text: 'Written: openapi.json',
  });
  expect(readFileSync(join(root, 'openapi.json'), 'utf8')).toStartWith('{\n  "openapi": "3.1.0"');
});
