import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Call, changed, type Command, type Output, UsageError } from './command.ts';
import { writeSources } from './files.ts';

/** What the project adds to Orbel, with the last version that it opens. */
export const appFile = 'bootstrap/app.ts';

const openedVersions = /\.versions\(\s*(\d+)\s*\)/;
// Up to two pairs of parentheses in a call: `new App(config, [postgres()])`.
const inCall = '(?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*';
const newApp = new RegExp(`new App\\(${inCall}\\)`);
// The strings come first: `'https://example.com'` holds no comment.
const comments = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\/.*|\/\*[^]*?\*\//g;

/** The code of `bootstrap/app.ts`. Throws out of a project. */
export function readApp(root: string): string {
  const path = join(root, appFile);

  if (!existsSync(path)) {
    throw new Error(`There is no ${appFile} here: run the command at the root of the project.`);
  }

  return readFileSync(path, 'utf8');
}

/** Finds in the code, never in its comments, that become spaces: each character keeps its place. */
function find(source: string, pattern: RegExp): RegExpExecArray | null {
  return pattern.exec(source.replace(comments, (text) => (text.startsWith('/') ? ' '.repeat(text.length) : text)));
}

/** The last version that the project opens, 1 when it says none. */
export function lastVersion(source: string): number {
  return Number(find(source, openedVersions)?.[1] ?? 1);
}

interface Place {
  /** The call that is written again. */
  readonly old: RegExp;
  /** What the call follows when there is none: the first of these that the code has. */
  readonly after: readonly RegExp[];
}

/** Writes a call at its place in the code. */
function write(source: string, call: string, { old: pattern, after }: Place): string {
  const old = find(source, pattern);
  const place = old ?? after.map((one) => find(source, one)).find((found) => found !== null);

  if (place === undefined) {
    throw new Error(`${appFile} has no new App(...): write ${call} after yours. Nothing was written.`);
  }

  const end = place.index + place[0].length;

  return old === null
    ? `${source.slice(0, end)}\n    ${call}${source.slice(end)}`
    : `${source.slice(0, old.index)}${call}${source.slice(end)}`;
}

/** Opens the versions up to this one, before the lines that name a version. */
export function openVersions(source: string, last: number): string {
  return write(source, `.versions(${String(last)})`, { old: openedVersions, after: [newApp] });
}

function newVersion({ root }: Call): Output {
  const source = readApp(root);
  const last = lastVersion(source);
  const added = String(last + 1);
  const entries = `usersRoutesV${added} in user.routes.ts, or ordersModuleV${added} in order.module.ts`;
  const next = `v${added} answers as v${String(last)}. For a domain that breaks its clients, export ${entries}.`;

  writeSources(root, new Map([[appFile, openVersions(source, last + 1)]]));

  return changed({ created: [], updated: [appFile], next });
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
  const [, since] = new RegExp(`since: (new Date\\(${inCall}\\))`).exec(earlier) ?? [];

  return since ?? `new Date('${new Date().toISOString().slice(0, 10)}')`;
}

/** The code that deprecates a version, in place of the line that did. */
function deprecated(source: string, version: string, sunset: string | undefined): string {
  const earlier = new RegExp(`\\.deprecate\\(\\s*${version}\\b${inCall}\\)`);
  const stop = sunset === undefined ? '' : `, sunset: new Date('${readDate(sunset)}')`;
  const call = `.deprecate(${version}, { since: ${sinceOf(find(source, earlier)?.[0] ?? '')}${stop} })`;

  return write(source, call, { old: earlier, after: [openedVersions, newApp] });
}

function readVersion(version: string, last: number): string {
  if (!/^[1-9]\d*$/.test(version)) {
    throw new UsageError('Give the version to deprecate: orbel version deprecate --sunset=2027-07-01 1');
  }

  if (Number(version) > last) {
    throw new UsageError(`The version ${version} is not open: the last one is ${String(last)}.`);
  }

  return version;
}

function deprecateVersion({ root, words: [given = ''], options: { sunset } }: Call): Output {
  const source = readApp(root);
  const version = readVersion(given, lastVersion(source));

  writeSources(root, new Map([[appFile, deprecated(source, version, sunset)]]));

  const headers = `the Deprecation header${sunset === undefined ? '' : ` and Sunset ${sunset}`}`;

  return changed({ created: [], updated: [appFile], next: `Every v${version} response now carries ${headers}.` });
}

/** The commands that start and end a version of the API. */
export const versionCommands: readonly Command[] = [
  {
    name: 'version new',
    description: 'Open the next API version, where each domain answers as in the last one',
    run: newVersion,
  },
  {
    name: 'version deprecate',
    description: 'Deprecate an API version: version deprecate --sunset=2027-07-01 1',
    options: ['sunset'],
    run: deprecateVersion,
  },
];
