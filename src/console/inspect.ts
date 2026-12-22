import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { App } from '../http/index.ts';
import type { Route } from '../routing/index.ts';
import { jsonSchemaOf } from '../validation/index.ts';
import { type Call, type Command, onApi, type Output, table } from './command.ts';

/** The version of the framework, as its package gives it. */
export function frameworkVersion(): string {
  const manifest = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');

  return (JSON.parse(manifest) as { readonly version: string }).version;
}

function showAbout(app: App): Output {
  const { config, routes } = app;
  const value = {
    orbel: frameworkVersion(),
    node: process.versions.node,
    environment: config.environment,
    debug: config.debug,
    storage: config.storesInDatabase ? 'database' : 'json',
    database: config.databaseUrl === undefined ? 'none' : app.database.driver.name,
    routes: routes.length,
  };

  const lines = Object.entries(value).map(([name, setting]) => `${name.padEnd(11)}  ${String(setting)}`);

  return { value, text: lines.join('\n') };
}

function versionOf(path: string): number {
  return Number(path.split('/')[1]?.slice(1));
}

function inputOf({ contract: { query, body } }: Route): Readonly<Record<string, unknown>> {
  return { query: query && jsonSchemaOf(query, 'input'), body: body && jsonSchemaOf(body, 'input') };
}

function describe(route: Route): Readonly<Record<string, unknown>> {
  const { method, path, contract } = route;

  return {
    method,
    path,
    version: versionOf(path),
    handler: route.handle.name,
    summary: contract.summary ?? '',
    ...inputOf(route),
  };
}

const columns = ['method', 'path', 'version', 'handler', 'summary'];

function rowOf(route: Readonly<Record<string, unknown>>): readonly string[] {
  return columns.map((column) => String(route[column]));
}

function showRoutes({ routes }: App): Output {
  const described = routes.map(describe);
  const head = columns.map((column) => column.toUpperCase());

  return { value: { routes: described }, text: table([head, ...described.map(rowOf)]) };
}

function writeDocument({ root }: Call, file: string, text: string): Output {
  writeFileSync(resolve(root, file), `${text}\n`);

  return { value: { written: file }, text: `Written: ${file}` };
}

function showDocument(app: App, call: Call): Output {
  const value = app.openapi();
  const text = JSON.stringify(value, null, 2);
  const { output } = call.options;

  return output === undefined ? { value, text } : writeDocument(call, output, text);
}

/** The commands that describe the API. */
export const inspectCommands: readonly Command[] = [
  { name: 'about', description: 'Show the versions and settings of the project', run: onApi(showAbout) },
  {
    name: 'routes',
    description: 'List the routes by version, with their input and handler',
    tool: true,
    run: onApi(showRoutes),
  },
  {
    name: 'openapi',
    description: 'Print the OpenAPI 3.1 document of the routes, or write it with --output=file',
    options: ['output'],
    tool: true,
    run: onApi(showDocument),
  },
];
