import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfig } from '../config/index.ts';
import { App } from '../http/index.ts';
import type { Router } from '../routing/index.ts';
import { integer, object } from '../schema/index.ts';
import type { Call, Output } from './command.ts';
import { frameworkVersion, inspectCommands } from './inspect.ts';

const User = object({ id: integer() });
const show = ({ params }: { readonly params: { readonly id: number } }): { readonly id: number } => params;

function v2(router: Router): void {
  router.get('/users/{id}', { summary: 'Show a user', query: object({ sort: integer() }), returns: User }, show);
  router.post('/users', { body: User }, () => undefined);
}

function build(): App {
  const app = new App(createConfig({ databasePath: ':memory:', name: 'Shop' }));

  app.version(2, v2);

  return app;
}

function run(name: string, given: Partial<Call> = {}): unknown {
  const command = inspectCommands.find((known) => known.name === name);

  return command?.run({ root: '.', build, options: {}, words: [], print: () => undefined, ...given });
}

test('about shows the versions and the settings', () => {
  const { value, text } = run('about') as Output;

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

test('routes shows each route, with its input for a program', () => {
  const { value, text } = run('routes') as Output;

  expect(text.split('\n').slice(0, 2)).toEqual([
    'METHOD  PATH            VERSION  HANDLER  SUMMARY',
    'GET     /v2/users/{id}  2        show     Show a user',
  ]);
  expect(value).toMatchObject({
    routes: [
      { method: 'GET', version: 2, handler: 'show', query: { type: 'object' }, body: undefined },
      { method: 'POST', summary: '', body: { type: 'object' } },
    ],
  });
});

test('openapi prints the document', () => {
  const { value, text } = run('openapi') as Output;

  expect(value).toMatchObject({ info: { title: 'Shop' }, paths: { '/v2/users/{id}': {} } });
  expect(JSON.parse(text)).toEqual(value);
});

test('openapi writes the document in a file of the project', () => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  expect(run('openapi', { options: { output: 'openapi.json' }, root })).toEqual({
    value: { written: 'openapi.json' },
    text: 'Written: openapi.json',
  });
  expect(readFileSync(join(root, 'openapi.json'), 'utf8')).toStartWith('{\n  "openapi": "3.1.0"');
});
