import type { Linter } from 'eslint';

import { detour, limits, runtimeGlobals, runtimeImports, runtimeModules, strictSyntax } from './limits.ts';

const roleMessage = 'This file does not know that role: AGENTS.md says what each file of a domain may use.';
const httpMessage = 'Only the routes and the controller of a domain know HTTP.';
const systemMessage = 'A use case reaches the system through its infrastructure.';
const pureMessage = 'The folder domain is pure: it uses its own files and the values of the language.';

/** The files of a role, by its name alone or after that of the model: `service.ts`, `user.service.ts`. */
function filesOf(role: string): string {
  return `src/*/{,*.}${role}.ts`;
}

/** The files of a flat domain that one of its files never imports: `./user.service.ts`. */
function roles(...names: readonly string[]): object {
  return { regex: `^\\./([^/]+\\.)?(${names.join('|')})\\.ts$`, message: roleMessage };
}

/** The layers of a rich domain that another one never imports. None knows the module that starts the domain. */
function layers(...names: readonly string[]): object {
  return { regex: `^(\\.\\./)+((${names.join('|')})/|([^/]+\\.)?module\\.ts$)`, message: roleMessage };
}

const framework = { regex: '^@orbel/framework$', message: httpMessage };
const server = { regex: '^(node:)?(https?|http2|net|tls)$', message: httpMessage };
const system = {
  regex: '^(node:)?(child_process|cluster|dgram|dns|fs|os|process|worker_threads)(/|$)',
  message: systemMessage,
};
const storage = { group: ['@orbel/framework/data', '@orbel/framework/database', 'kysely'], message: roleMessage };
const orm = {
  regex: '^(drizzle-orm|typeorm|sequelize|objection|@(prisma|sequelize|mikro-orm)/[^/]+)(/|$)',
  message: 'Only a service, or the infrastructure of a domain, imports an ORM.',
};
// A controller names the types of a page, and never opens a table.
const tables = { group: ['@orbel/framework/*'], importNamePattern: '^(Storage|Table|Database)$', message: roleMessage };
// Another domain is reached through its use cases, with the params that they take, and its model.
const anotherDomain = '^(\\.\\./)+(src/)?(?!(domain|application|infrastructure|http)/)[^./][^/]*';
const inside = {
  regex: `${anotherDomain}/(([^/]+\\.)?(routes|controller|response|module)\\.ts$|(http|infrastructure)/)`,
  message: 'Another domain is reached through its service, or its model.',
};
const endpoints = {
  regex: '^\\.\\./src/(?![^/]+/([^/]+\\.)?(routes|module)\\.ts$)',
  message: 'This file lists the routes or the module of each domain, and uses nothing else of it.',
};
const anyDomain = { regex: '^(\\.\\./)+src/', message: 'A middleware uses HTTP and the core, and no domain.' };
const pure = { regex: '^(?!\\./)', message: pureMessage };
// A file in a folder of the domain also reaches the one above.
const nestedPure = { regex: '^(?!\\.\\.?/(?!\\.\\./))', message: pureMessage };

// A file in a folder of a layer has no use for the root either, so that `**` counts for none.
// Back into the project by the name of its folder, or from the root of the disk, a path hides where it goes too.
function escape(files: string): object {
  const depth = files.replace('/**', '').split('/').length;

  return {
    regex: `^((\\.\\./){${String(depth)}}|/|file:)`,
    message: 'This path leaves the project.',
  };
}

// The global object gives every other one: a variable that holds it would hide them.
const globalObjects = ['globalThis', 'global'].map((name) => ({
  name,
  message: 'Name the global itself: the global object hides what this file uses.',
}));

function refuse(files: string, patterns: readonly object[], globals: readonly object[] = []): Linter.Config {
  const hidden = globals.length > 0 ? globalObjects : [];

  return {
    files: [files],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: runtimeImports, patterns: [runtimeModules, detour, escape(files), ...patterns] },
      ],
      'no-restricted-globals': ['error', ...runtimeGlobals, ...globals, ...hidden],
    },
  };
}

const httpGlobals = ['Headers', 'Request', 'Response'].map((name) => ({ name, message: httpMessage }));
const outside = ['fetch', 'process', 'EventSource', 'WebSocket'];
const impure = outside.map((name) => ({ name, message: pureMessage }));
const reachesOut = outside.map((name) => ({ name, message: systemMessage }));
const withoutHttp = [framework, server, inside];

// The files that no role below names: those of a role have this rule in their own list.
const withoutOrm: Linter.Config = {
  files: ['src/**/*.ts', 'bootstrap/**/*.ts', 'database/**/*.ts'],
  rules: {
    'no-restricted-imports': ['error', { paths: runtimeImports, patterns: [runtimeModules, detour, orm] }],
  },
};

/** What each file of a flat domain may use. */
const flat = [
  // The model of a domain, and the files that a service adds: the client of another API, a query.
  refuse(
    'src/*/*.ts',
    [...withoutHttp, orm, roles('routes', 'controller', 'params', 'response', 'service')],
    httpGlobals,
  ),
  refuse(
    filesOf('params'),
    [...withoutHttp, storage, orm, roles('routes', 'controller', 'response', 'service')],
    httpGlobals,
  ),
  refuse(filesOf('response'), [...withoutHttp, storage, orm, roles('routes', 'controller', 'service')], httpGlobals),
  refuse(filesOf('service'), [...withoutHttp, roles('routes', 'controller', 'response')], httpGlobals),
  refuse(filesOf('controller'), [server, tables, orm, inside, roles('routes')]),
  refuse(filesOf('routes'), [server, tables, orm, inside]),
];

/** What each layer of a rich domain may use, and its module, which binds them. */
const layered = [
  refuse('src/*/domain/*.ts', [pure], [...httpGlobals, ...impure]),
  refuse('src/*/domain/*/**/*.ts', [nestedPure], [...httpGlobals, ...impure]),
  refuse(
    'src/*/application/**/*.ts',
    [...withoutHttp, system, storage, orm, layers('infrastructure', 'http')],
    [...httpGlobals, ...reachesOut],
  ),
  refuse('src/*/infrastructure/**/*.ts', [inside, layers('http')]),
  refuse('src/*/http/**/*.ts', [server, tables, orm, inside, layers('infrastructure')]),
  refuse(filesOf('module'), [server, orm, inside]),
];

const bootstrap = [
  refuse('bootstrap/app.ts', [server, orm, inside]),
  // A middleware holds for every domain: it knows none of them.
  refuse('bootstrap/middleware/**/*.ts', [server, storage, orm, anyDomain]),
  refuse('bootstrap/routes.ts', [server, tables, orm, endpoints]),
  refuse('database/seeds/*.ts', [server, orm, inside]),
];

// A folder such as config/ never comes beside those of a project.
const misplaced: Linter.Config = {
  files: ['*/**/*.ts'],
  ignores: ['src/**', 'bootstrap/*.ts', 'bootstrap/middleware/**', 'database/**', 'tests/**'],
  rules: {
    'no-restricted-syntax': [
      'error',
      {
        selector: 'Program',
        message: 'The code lives in src/, bootstrap/, bootstrap/middleware/, database/ or tests/.',
      },
    ],
  },
};

// One object answers every request: what one of them wrote in it would leak into the next.
const shared: Linter.Config = {
  files: [filesOf('service'), filesOf('controller'), 'src/*/application/**/*.ts', 'src/*/http/**/*.ts'],
  rules: {
    'no-restricted-syntax': [
      'error',
      ...strictSyntax,
      {
        selector: 'PropertyDefinition:not([readonly=true])',
        message: 'A service and a controller are shared by the requests: their fields are readonly.',
      },
    ],
  },
};

// What `npm run build` writes: its TypeScript has the rules.
const built: Linter.Config = { ignores: ['dist/'] };

/**
 * The rules of a project: the limits of the code, and what each file of a domain, flat or in layers, may use. All of
 * `eslint.config.ts`: `export default project(import.meta.dirname);`.
 */
export function project(root: string): Linter.Config[] {
  return [built, ...limits(root), withoutOrm, ...flat, ...layered, ...bootstrap, misplaced, shared];
}
