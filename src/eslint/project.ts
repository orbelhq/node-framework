import { globSync } from 'node:fs';
import { basename, dirname } from 'node:path';

import type { Linter } from 'eslint';

import { detour, limits, runtimeGlobals, runtimeImports, runtimeModules, strictSyntax } from './limits.ts';
import type { Place } from './uses.ts';

const roleMessage = 'This file does not know that role: AGENTS.md says what each file of a domain may use.';
const httpMessage = 'Only the routes and the controller of a domain know HTTP.';
const systemMessage = 'A use case reaches the system through its infrastructure.';
const pureMessage = 'The folder domain is pure: it uses its own files and the values of the language.';

/** The files of a role, by its name alone or after that of the model: `service.ts`, `user.service.ts`. */
function filesOf(role: string, domain = '*'): string {
  return `src/${domain}/{,*.}${role}.ts`;
}

/** The files of the jobs: `order.jobs.ts` holds the handlers, `receipt.job.ts` a job. */
const jobFiles = '{jobs,*.jobs,*.job}.ts';

/** The files of a flat domain that one of its files never imports: `./user.service.ts`. */
function roles(...names: readonly string[]): object {
  return { regex: `^\\./([^/]+\\.)?(${names.join('|')})\\.ts$`, message: roleMessage };
}

/** The layers of a rich domain that another one never imports. None knows the module that starts the domain. */
function layers(...names: readonly string[]): object {
  return { regex: `^(\\.\\./)+((${names.join('|')})/|([^/]+\\.)?module\\.ts$)`, message: roleMessage };
}

const framework = { regex: '^@orbel/framework$', message: httpMessage };
// The jobs name the application that gives them what they need, and nothing of HTTP.
const application = { ...framework, importNamePattern: '^(?!App$)' };
const server = { regex: '^(node:)?(https?|http2|net|tls)$', message: httpMessage };
const system = {
  regex: '^(node:)?(child_process|cluster|dgram|dns|fs|os|process|worker_threads)(/|$)',
  message: systemMessage,
};
const storage = { group: ['@orbel/framework/data', '@orbel/framework/database'], message: roleMessage };
// The jobs are stored with the rows: a use case asks a port for one, and an adapter enqueues it.
const jobs = {
  regex: '^@orbel/framework/jobs$',
  message: 'A use case leaves a job to a port of its domain: the infrastructure enqueues it.',
};
const orm = {
  regex: '^(drizzle-orm|typeorm|sequelize|objection|@(prisma|sequelize|mikro-orm)/[^/]+)(/|$)',
  message:
    'Only the storage of a domain imports an ORM: its infrastructure, or in a flat one its service, model or own file.',
};
// A controller names the types of a page, and never opens a table.
const tables = { group: ['@orbel/framework/*'], importNamePattern: '^(Storage|Table|Database)$', message: roleMessage };
const queries = {
  regex: '^(kysely|pg|mysql2|mariadb|postgres|better-sqlite3|sqlite3|node:sqlite)(/|$)',
  message: 'Only the storage of a domain writes a query, or knows the driver of the database.',
};
// `bootstrap/app.ts` alone gives the application its driver.
const sql = [queries, { ...queries, regex: '^@orbel/framework/(postgres|mysql)$' }];
// What builds an adapter hands it the storage, and never opens a table of it.
const opened = { group: ['@orbel/framework/*'], importNamePattern: '^(Table|Database)$', message: roleMessage };
// Another domain is reached through its use cases, with the params that they take, and its model.
const anotherDomain = '^(\\.\\./)+(src/)?(?!(domain|application|infrastructure|interfaces)/)[^./][^/]*';
const inside = {
  regex: `${anotherDomain}/(([^/]+\\.)?(routes|controller|response|jobs?|module)\\.ts$|(interfaces|infrastructure)/)`,
  message: 'Another domain is reached through its service, or its model.',
};
const endpoints = {
  regex: '^\\.\\./src/(?![^/]+/([^/]+\\.)?(routes|jobs|module)\\.ts$)',
  message: 'This file lists the routes and the jobs, or the module, of each domain, and uses nothing else of it.',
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
// A handler calls its service or a use case, and opens no table.
const laterWork = [application, server, inside, storage, ...sql, orm];

/** The domains in layers of the project: each one has a folder with the name of a layer. */
function layeredDomains(root: string): readonly string[] {
  const folders = globSync('src/*/{domain,application,infrastructure,interfaces}', { cwd: root });

  return [...new Set(folders.map((folder) => basename(dirname(folder))))];
}

/** Outside of the storage of a domain, the files that no list below names. */
function unnamed(files: string[], refused: readonly object[]): Linter.Config {
  return {
    files,
    rules: {
      'no-restricted-imports': ['error', { paths: runtimeImports, patterns: [runtimeModules, detour, ...refused] }],
    },
  };
}

/** What the model of a domain, its service and the files that it adds, such as a query, leave to its infrastructure. */
interface Refused {
  readonly service: readonly object[];
  readonly others: readonly object[];
}

/** What the model of a domain, its service and the files that it adds may use. */
function inner(domain: string, refused: Refused): readonly Linter.Config[] {
  const others = roles('routes', 'controller', 'params', 'response', 'service');

  return [
    refuse(`src/${domain}/*.ts`, [...withoutHttp, ...refused.others, others], httpGlobals),
    refuse(
      filesOf('service', domain),
      [...withoutHttp, ...refused.service, roles('routes', 'controller', 'response')],
      httpGlobals,
    ),
  ];
}

/** What the roles of a domain that call its service, or name what it takes and gives, may use. */
function outer(domain: string): readonly Linter.Config[] {
  const stored = [...withoutHttp, storage, ...sql, orm];

  return [
    refuse(filesOf('params', domain), [...stored, roles('routes', 'controller', 'response', 'service')], httpGlobals),
    refuse(filesOf('response', domain), [...stored, roles('routes', 'controller', 'service')], httpGlobals),
    refuse(`src/${domain}/${jobFiles}`, [...laterWork, roles('routes', 'controller', 'response')], httpGlobals),
    refuse(filesOf('controller', domain), [server, tables, ...sql, orm, inside, roles('routes')]),
    refuse(filesOf('routes', domain), [server, tables, ...sql, orm, inside]),
  ];
}

/** What each file of a flat domain may use, or each one beside the layers of a domain, which leaves more out. */
function flat(domain = '*', refused: Refused = { service: [], others: [] }): readonly Linter.Config[] {
  return [...inner(domain, refused), ...outer(domain)];
}

/** What each layer of a rich domain may use, and its module, which binds them. */
const layered = [
  refuse('src/*/domain/*.ts', [pure], [...httpGlobals, ...impure]),
  refuse('src/*/domain/*/**/*.ts', [nestedPure], [...httpGlobals, ...impure]),
  refuse(
    'src/*/application/**/*.ts',
    [...withoutHttp, system, storage, jobs, ...sql, orm, layers('infrastructure', 'interfaces')],
    [...httpGlobals, ...reachesOut],
  ),
  refuse('src/*/infrastructure/**/*.ts', [inside, layers('interfaces')]),
  refuse(`src/*/infrastructure/${jobFiles}`, [...laterWork, layers('interfaces')], httpGlobals),
  refuse('src/*/interfaces/**/*.ts', [server, tables, ...sql, orm, inside, layers('infrastructure')]),
  refuse(filesOf('module'), [server, opened, ...sql, orm, inside]),
];

const bootstrap = [
  refuse('bootstrap/app.ts', [server, tables, queries, orm, inside]),
  // A middleware holds for every domain: it knows none of them.
  refuse('bootstrap/middleware/**/*.ts', [server, storage, ...sql, orm, anyDomain]),
  refuse('bootstrap/routes.ts', [server, tables, ...sql, orm, endpoints]),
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
const readonlyFields = {
  selector: 'PropertyDefinition:not([readonly=true])',
  message: 'A service and a controller are shared by the requests: their fields are readonly.',
};

// What the code of a service and of a controller never has, in the domains in layers too.
const shared: Linter.Config = {
  files: [filesOf('service'), filesOf('controller'), 'src/*/application/**/*.ts', 'src/*/interfaces/**/*.ts'],
  rules: { 'no-restricted-syntax': ['error', ...strictSyntax, readonlyFields] },
};

// The name that `interfaces/` had: its files would leave the rules of the layers without a word.
const renamed: Linter.Config = {
  files: ['src/*/http/**/*.ts'],
  rules: {
    'no-restricted-syntax': [
      'error',
      ...strictSyntax,
      { selector: 'Program', message: 'Rename this folder to interfaces/, as the layer that faces the client.' },
    ],
  },
};

const shapes = [misplaced, shared, renamed];

// What faces the client: these roles of a flat domain, and the layer of a rich one.
const facingClient = [...['controller', 'params', 'response'].map((role) => filesOf(role)), 'src/*/interfaces/**/*.ts'];

/** What each file of a project does with the storage, that no import shows: `app.storage` gives it. */
function places(root: string, domains: readonly string[]): readonly Linter.Config[] {
  const place = (name: Place, files: string[]): Linter.Config => ({
    files,
    rules: { 'orbel/storage': ['error', { root, place: name }] },
  });
  const entries = [filesOf('routes'), filesOf('module'), `src/*/{,infrastructure/}${jobFiles}`];

  // The last one that names a file holds.
  return [
    place('storage', ['src/*/**/*.ts']),
    place('service', [filesOf('service')]),
    ...domains.flatMap((domain) => [
      place('rules', [`src/${domain}/**/*.ts`]),
      place('beside', [filesOf('service', domain)]),
      place('storage', [`src/${domain}/infrastructure/**/*.ts`]),
    ]),
    place('interfaces', facingClient),
    place('entry', [...entries, 'src/*/interfaces/**/{,*.}routes.ts', 'bootstrap/**/*.ts']),
  ];
}

// What `npm run build` writes: its TypeScript has the rules.
const built: Linter.Config = { ignores: ['dist/'] };

/**
 * The rules of a project: the limits of the code, and what each file of a domain, flat or in layers, may use. All of
 * `eslint.config.ts`: `export default project(import.meta.dirname);`.
 */
export function project(root: string): Linter.Config[] {
  const domains = layeredDomains(root);
  const toLayers = { service: [opened, ...sql, orm], others: [storage, ...sql, orm] };
  const besideLayers = domains.flatMap((domain) => [
    unnamed([`src/${domain}/**/*.ts`], toLayers.others),
    ...flat(domain, toLayers),
  ]);

  return [
    built,
    ...limits(root),
    unnamed(['src/*.ts', 'bootstrap/**/*.ts', 'database/**/*.ts'], [orm]),
    ...flat(),
    ...besideLayers,
    ...layered,
    ...bootstrap,
    ...shapes,
    ...places(root, domains),
  ];
}
