import type { Linter } from 'eslint';

import { limits, runtimeGlobals, runtimeImports, runtimeModules } from './limits.ts';

const roleMessage = 'This file does not know that role: AGENTS.md says what each file of a domain may use.';
const httpMessage = 'Only the routes and the controller of a domain know HTTP.';

/** A role of a domain that a file never imports: its own `./service.ts`. */
function roles(...names: readonly string[]): object {
  return { group: names.map((name) => `./${name}.ts`), message: roleMessage };
}

const framework = { regex: '^@orbel/framework$', message: httpMessage };
const server = { group: ['http', 'http2', 'https', 'net', 'tls'].flatMap((name) => [name, `node:${name}`]) };
const storage = { group: ['@orbel/framework/store', '@orbel/framework/database', 'kysely'], message: roleMessage };
// A controller names the types of a page, and never opens a table.
const tables = { group: ['@orbel/framework/*'], importNamePattern: '^(Storage|Table|Database)$', message: roleMessage };
// Another domain is reached through its service and its model.
const inside = {
  group: ['routes', 'controller', 'params', 'response'].map((name) => `../*/${name}.ts`),
  message: 'Another domain is reached through its service, or its model.',
};
const seeds = { group: inside.group.map((path) => path.replace('../*', '**')), message: inside.message };
const endpoints = { group: ['../src/**', '!../src/*/', '!../src/*/routes.ts'], message: roleMessage };

function refuse(files: string, patterns: readonly object[], globals: readonly object[] = []): Linter.Config {
  return {
    files: [files],
    rules: {
      'no-restricted-imports': ['error', { paths: runtimeImports, patterns: [runtimeModules, ...patterns] }],
      'no-restricted-globals': ['error', ...runtimeGlobals, ...globals],
    },
  };
}

const httpGlobals = ['Headers', 'Request', 'Response'].map((name) => ({ name, message: httpMessage }));
const withoutHttp = [framework, server, inside];

/**
 * The rules of a project: the limits of the code, and what each file of a domain may use. All of `eslint.config.ts`:
 * `export default project(import.meta.dirname);`.
 */
export function project(root: string): Linter.Config[] {
  return [
    ...limits(root),
    // The model of a domain, and the files that a service adds: the client of another API, a query.
    refuse('src/*/*.ts', [...withoutHttp, roles('routes', 'controller', 'params', 'response', 'service')], httpGlobals),
    refuse(
      'src/*/params.ts',
      [...withoutHttp, storage, roles('routes', 'controller', 'response', 'service')],
      httpGlobals,
    ),
    refuse('src/*/response.ts', [...withoutHttp, storage, roles('routes', 'controller', 'service')], httpGlobals),
    refuse('src/*/service.ts', [...withoutHttp, roles('routes', 'controller', 'response')], httpGlobals),
    refuse('src/*/controller.ts', [server, tables, inside, roles('routes')]),
    refuse('src/*/routes.ts', [server, tables, inside]),
    refuse('routes/*.ts', [endpoints]),
    refuse('database/seeds/*.ts', [seeds]),
  ];
}
