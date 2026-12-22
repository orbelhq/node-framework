import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Call, changed, type Command, type Output, UsageError } from './command.ts';
import { writeSources } from './files.ts';

const api = 'routes/api.ts';

function fileOf(version: number): string {
  return `routes/v${String(version)}.ts`;
}

/** The last version of the project, 0 when it has none. */
export function lastVersion(root: string): number {
  const folder = join(root, 'routes');
  const files = existsSync(folder) ? readdirSync(folder) : [];

  return Math.max(0, ...files.map((file) => Number(/^v(\d+)\.ts$/.exec(file)?.[1] ?? 0)));
}

/** The code of a version for the next one: its function, and what its comments say of its number. */
export function renameVersion(source: string, last: number): string {
  const number = String(last);

  return source.replace(
    new RegExp(`(\\bv|\\bversion[ (])${number}\\b`, 'gi'),
    (_match, word: string) => `${word}${String(last + 1)}`,
  );
}

// The line that serves a version, on one line or more: `app.version(1, v1);`, with its deprecation if it has one.
function callPattern(version: number): RegExp {
  const number = String(version);

  return new RegExp(`app\\.version\\(\\s*${number},\\s*v${number}\\b[^;]*;`);
}

// The import of a version, with the quotes that the project uses.
function importPattern(version: number): RegExp {
  const number = String(version);

  return new RegExp(`import \\{ v${number} \\} from (['"])\\./v${number}\\.ts\\1;`);
}

function replaceLine(source: string, pattern: RegExp, replace: (line: string) => string): string {
  if (!pattern.test(source)) {
    throw new Error(`${api} imports and serves no such version, as app.version(1, v1) does: nothing was written.`);
  }

  return source.replace(pattern, replace);
}

function registerVersion(source: string, last: number): string {
  const next = String(last + 1);
  const imported = replaceLine(source, importPattern(last), (line) => `${line}\n${renameVersion(line, last)}`);

  return replaceLine(imported, callPattern(last), (line) => `${line}\n  app.version(${next}, v${next});`);
}

function versionToCopy(root: string): number {
  const last = lastVersion(root);

  if (last === 0) {
    throw new Error(`There is no ${fileOf(1)} here: there is no version to start from.`);
  }

  return last;
}

function read(root: string, path: string): string {
  return readFileSync(join(root, path), 'utf8');
}

/** The file of a version, then the files of its folder, `routes/v1/products.ts`, one for each module. */
function filesOf(root: string, version: number): readonly string[] {
  const folder = `routes/v${String(version)}`;
  const names = existsSync(join(root, folder)) ? readdirSync(join(root, folder)).toSorted() : [];

  return [fileOf(version), ...names.map((name) => `${folder}/${name}`)];
}

function newVersion({ root }: Call): Output {
  const last = versionToCopy(root);
  const copies = new Map(
    filesOf(root, last).map((file) => [renameVersion(file, last), renameVersion(read(root, file), last)] as const),
  );
  const updated = registerVersion(read(root, api), last);
  const next = `Change in ${fileOf(last + 1)} only what breaks clients; v${String(last)} keeps working.`;

  writeSources(root, new Map([...copies, [api, updated]]));

  return changed({ created: [...copies.keys()], updated: [api], next });
}

function readDate(text: string): string {
  const date = new Date(`${text}T00:00:00Z`);

  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new UsageError('Give the date the version stops answering as YYYY-MM-DD: --sunset=2027-07-01');
  }

  return text;
}

interface Dates {
  readonly code: string;
  /** What the clients read of them. */
  readonly headers: string;
}

function datesOf(sunset: string | undefined): Dates {
  const since = `since: new Date('${new Date().toISOString().slice(0, 10)}')`;

  return sunset === undefined
    ? { code: `{ ${since} }`, headers: 'the Deprecation header' }
    : {
        code: `{ ${since}, sunset: new Date('${readDate(sunset)}') }`,
        headers: `the Deprecation header and Sunset ${sunset}`,
      };
}

function deprecateVersion({ root, words: [version = ''], options }: Call): Output {
  if (!/^[1-9]\d*$/.test(version)) {
    throw new UsageError('Give the version to deprecate: orbel version deprecate --sunset=2027-07-01 1');
  }

  const { code, headers } = datesOf(options['sunset']);
  const call = `app.version(${version}, v${version}, ${code});`;

  writeSources(root, new Map([[api, replaceLine(read(root, api), callPattern(Number(version)), () => call)]]));

  return changed({ created: [], updated: [api], next: `Every v${version} response now carries ${headers}.` });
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
