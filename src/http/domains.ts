import { existsSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

import { type Entry, type EntryRole, entriesIn } from './entries.ts';

/** A folder of `src/`. */
export interface Domain {
  readonly name: string;
  /** What answers for it, one for each version that changes it, in their order. */
  readonly entries: readonly Entry[];
  /** The function of its jobs, if any. */
  readonly jobs: readonly Entry[];
}

/** The files of these roles, by their name alone or after that of the model: `routes.ts`, `user.routes.ts`. */
function having(files: readonly string[], ...roles: readonly string[]): readonly string[] {
  const named = new RegExp(`(^|[./])(${roles.join('|')})\\.[jt]s$`);

  return files.filter((file) => named.test(file));
}

function refuseTwins(folder: string, entries: readonly Entry[]): void {
  const twin = entries.find((entry, index) =>
    entries.slice(0, index).some(({ kind, version }) => kind === entry.kind && version === entry.version),
  );

  if (twin !== undefined) {
    const { kind, version } = twin;

    throw new TypeError(`${folder} has two functions ${kind} for version ${String(version)}: make one of them.`);
  }
}

async function entriesOf(folder: string, files: readonly string[], role: EntryRole): Promise<readonly Entry[]> {
  const paths = having(files, role).map((file) => join(folder, file));
  const entries = (await Promise.all(paths.map((path) => entriesIn(path, role)))).flat();

  refuseTwins(folder, entries);

  return entries;
}

// In a version, the module answers in place of the routes, that it calls.
function served(modules: readonly Entry[], routes: readonly Entry[]): readonly Entry[] {
  const own = modules.filter(({ kind }) => kind === 'Module');
  const others = routes.filter(({ version }) => own.every((entry) => entry.version !== version));

  return [...own, ...others].sort((one, other) => one.version - other.version);
}

// A misspelt `user.route.ts`, or layers without a module, would answer nobody. The module of the domain may give its
// jobs only. The webhooks have no version: `bootstrap/app.ts` serves them.
function refuseMute(folder: string, files: readonly string[]): void {
  const mute = having(files, 'controller', 'routes', 'module').find((file) => !/^[^/]*module\.[jt]s$/.test(file));

  if (mute !== undefined && having(files, 'webhooks').length === 0) {
    const entry = 'usersRoutes in user.routes.ts, or ordersModule in order.module.ts';

    throw new TypeError(`${join(folder, mute)} answers nobody: export ${entry}, right in the folder ${folder}.`);
  }
}

async function readDomain(source: string, name: string): Promise<Domain> {
  const folder = join(source, name);
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((file) => file.split(sep).join('/'));
  const own = files.filter((file) => !file.includes('/'));
  const modules = await entriesOf(folder, own, 'module');
  const routes = await entriesOf(folder, own, 'routes');
  const jobs = await entriesOf(folder, own, 'jobs');
  const entries = served(modules, routes);

  if (entries.length === 0) {
    refuseMute(folder, files);
  }

  const handlers = modules.filter(({ kind }) => kind === 'Jobs');

  return { name, entries, jobs: handlers.length > 0 ? handlers : jobs };
}

function foldersOf(source: string): readonly string[] {
  if (!existsSync(source)) {
    throw new TypeError(`There is no folder ${source}, that holds the domains: src/main.ts gives import.meta.dirname.`);
  }

  const inside = readdirSync(source, { withFileTypes: true });
  const files = inside.filter((one) => one.isFile()).map(({ name }) => name);
  const [stray] = having(files, 'controller', 'jobs', 'module', 'routes', 'webhooks');

  if (stray !== undefined) {
    throw new TypeError(`${join(source, stray)} is in no domain: move it to a folder of its own, such as src/users/.`);
  }

  return inside
    .filter((one) => one.isDirectory())
    .map(({ name }) => name)
    .sort();
}

/**
 * The domains of a project: the folders of `src/`, in the order of their names. Reads each file once. Throws for what
 * would be left out or guessed.
 */
export async function readDomains(source: string): Promise<readonly Domain[]> {
  return Promise.all(foldersOf(source).map((name) => readDomain(source, name)));
}
