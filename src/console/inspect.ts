import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { App } from '../http/index.ts';
import type { Route } from '../routing/index.ts';
import { inputSchema } from '../mcp/index.ts';
import { type Call, type Command, onApi, type Output, table } from './command.ts';

/** The version of the framework, as its package gives it. */
export function frameworkVersion(): string {
  const manifest = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');

  return (JSON.parse(manifest) as { readonly version: string }).version;
}

function showAbout(app: App): Output {
  const { config, endpoints } = app;
  const value = {
    orbel: frameworkVersion(),
    node: process.versions.node,
    environment: config.environment,
    debug: config.debug,
    database: app.database.driver.name,
    routes: endpoints.length,
  };

  const lines = Object.entries(value).map(([name, setting]) => `${name.padEnd(11)}  ${String(setting)}`);

  return { value, text: lines.join('\n') };
}

function versionOf(path: string): number | null {
  const [, version] = /^\/v(\d+)\//.exec(path) ?? [];

  return version === undefined ? null : Number(version);
}

interface Described {
  readonly method: string;
  readonly path: string;
  readonly version: number | null;
  readonly handler: string;
  readonly summary: string;
  readonly tool: boolean;
  /** The JSON Schema of what the route takes: its path, its query and its body. */
  readonly input: object;
}

function describe(route: Route): Described {
  const { method, path, contract } = route;

  return {
    method,
    path,
    version: versionOf(path),
    handler: route.handle.name,
    summary: contract.summary ?? '',
    tool: contract.mcp === true,
    input: inputSchema(route),
  };
}

const columns = ['method', 'path', 'version', 'handler', 'summary'] as const;

function rowOf(route: Described): readonly string[] {
  return columns.map((column) => String(route[column] ?? ''));
}

function showRoutes({ endpoints, pending }: App): Output {
  const described = endpoints.map(describe);
  const head = columns.map((column) => column.toUpperCase());

  const waiting = pending.map((entry) => `Not served, as its version is not open: ${entry}`);

  return {
    value: { routes: described, pending },
    text: [table([head, ...described.map(rowOf)]), ...waiting].join('\n'),
  };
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
