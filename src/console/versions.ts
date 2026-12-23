import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Call, changed, type Command, type Output, UsageError } from './command.ts';
import { writeSources } from './files.ts';

/** The list of the domains of a project, that each version serves. */
export const routesFile = 'bootstrap/routes.ts';

/** The code of `bootstrap/routes.ts`. Throws out of a project. */
export function readRoutes(root: string): string {
  const path = join(root, routesFile);

  if (!existsSync(path)) {
    throw new Error(`There is no ${routesFile} here: run the command at the root of the project.`);
  }

  return readFileSync(path, 'utf8');
}

/** The last version that `bootstrap/routes.ts` serves, 0 when it has none. */
export function lastVersion(source: string): number {
  return Math.max(0, ...Array.from(source.matchAll(/\.version\(\s*(\d+)/g), ([, number]) => Number(number)));
}

// The list of the domains of a version: `const v1 = [usersRoutes];`, on one line or more, with its type if it has one.
function listPattern(version: number): RegExp {
  return new RegExp(`^(?:export )?const v${String(version)}\\b[^=]*= \\[([^\\]]*)\\];`, 'm');
}

// The call that serves a version, `.version(1, ...v1)`, and the one that deprecates it, if any, whose dates are calls.
function callPattern(version: number): RegExp {
  const number = String(version);
  const dates = '(?:[^()]|\\([^()]*\\))*';

  return new RegExp(`\\.version\\(\\s*${number}\\b[^()]*\\)(\\s*\\.deprecate\\(\\s*${number}\\b${dates}\\))?`);
}

function replaceCode(source: string, pattern: RegExp, replace: (...found: readonly string[]) => string): string {
  if (!pattern.test(source)) {
    throw new Error(
      `${routesFile} has no such version, as const v1 = [...] and .version(1, ...v1) declare it: nothing was written.`,
    );
  }

  return source.replace(pattern, replace);
}

/** What a version lists: the functions of the routes of its domains. Undefined without its list. */
export function domainsOf(source: string, version: number): string | undefined {
  return listPattern(version).exec(source)?.[1];
}

// A comma for the last domain of a list that has none after it. It goes on a line of its own, out of a comment.
function separatorOf(listed: string): string {
  const code = listed.replace(/\/\/.*|\/\*.*?\*\//g, '').trimEnd();

  return code === '' || code.endsWith(',') ? '\n' : '\n, ';
}

/** Adds a domain at the end of the list of a version. */
export function addDomain(source: string, version: number, routes: string): string {
  const separator = separatorOf(domainsOf(source, version) ?? '');

  return replaceCode(source, listPattern(version), (list) => `${list.replace(/\s*\];$/, '')}${separator}${routes}];`);
}

/** Adds a version after the last one, with these domains. */
export function addVersion(source: string, version: number, domains: string): string {
  const last = lastVersion(source);
  const next = String(version);
  const words = `/** Version ${next} of the API, served under /v${next}: the routes of each domain. */`;
  const listed = replaceCode(
    source,
    listPattern(last),
    (code) => `${code}\n\n${words}\nconst v${next} = [${domains}];`,
  );

  return replaceCode(listed, callPattern(last), (code) => `${code}\n    .version(${next}, ...v${next})`);
}

function newVersion({ root }: Call): Output {
  const source = readRoutes(root);
  const last = lastVersion(source);
  const [list, kept] = [`v${String(last + 1)}`, `v${String(last)}`];
  const next = `In the list ${list}, replace only the routes of the domains that break clients; ${kept} keeps working.`;

  writeSources(root, new Map([[routesFile, addVersion(source, last + 1, domainsOf(source, last) ?? '')]]));

  return changed({ created: [], updated: [routesFile], next });
}

function readDate(text: string): string {
  const date = new Date(`${text}T00:00:00Z`);

  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new UsageError('Give the date the version stops answering as YYYY-MM-DD: --sunset=2027-07-01');
  }

  if (date.getTime() <= Date.now()) {
    throw new UsageError('The version must stop answering after today.');
  }

  return text;
}

// The clients have read the first date: a version that was already deprecated keeps it.
function sinceOf(earlier: string): string {
  const [, date = new Date().toISOString().slice(0, 10)] = /since: new Date\('([\d-]+)'\)/.exec(earlier) ?? [];

  return date;
}

function deprecateVersion({ root, words: [version = ''], options }: Call): Output {
  if (!/^[1-9]\d*$/.test(version)) {
    throw new UsageError('Give the version to deprecate: orbel version deprecate --sunset=2027-07-01 1');
  }

  const { sunset } = options;
  const stop = sunset === undefined ? '' : `, sunset: new Date('${readDate(sunset)}')`;
  const written = replaceCode(readRoutes(root), callPattern(Number(version)), (code, earlier = '') => {
    const kept = code.slice(0, code.length - earlier.length);

    return `${kept}\n    .deprecate(${version}, { since: new Date('${sinceOf(earlier)}')${stop} })`;
  });

  writeSources(root, new Map([[routesFile, written]]));

  const headers = `the Deprecation header${sunset === undefined ? '' : ` and Sunset ${sunset}`}`;

  return changed({ created: [], updated: [routesFile], next: `Every v${version} response now carries ${headers}.` });
}

/** The commands that start and end a version of the API. */
export const versionCommands: readonly Command[] = [
  { name: 'version new', description: 'Start the next API version from the last one', run: newVersion },
  {
    name: 'version deprecate',
    description: 'Deprecate an API version: version deprecate --sunset=2027-07-01 1',
    options: ['sunset'],
    run: deprecateVersion,
  },
];
