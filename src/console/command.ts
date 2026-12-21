import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { parseFields } from './fields.ts';
import { type Names, namesOf } from './names.ts';
import { linesOf, register, resourceFiles } from './resource.ts';

/** How the command is written. */
const usage = `orbel make resource Product name:string price:number

Writes the module of a resource and its routes, with their tests, and adds them to version 1.
Types of a field: string, email, url, uuid, date, datetime, integer, number, boolean.`;

const version = 'src/routes/v1.ts';

/** Where a command runs, and where it writes what it has to say. */
export interface Terminal {
  readonly root: string;
  readonly print: (text: string) => void;
}

// The project formats the files with its own settings: the length of a name moves the ends of the lines.
function format(root: string, paths: readonly string[]): void {
  const prettier = join('node_modules', 'prettier', 'bin', 'prettier.cjs');
  const { status } = spawnSync(process.execPath, [prettier, '--log-level', 'silent', '--write', ...paths], {
    cwd: root,
  });

  if (status !== 0) {
    throw new Error('The files are written, but Prettier did not format them. Run: bunx prettier --write src');
  }
}

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function check(root: string, { path }: Names): void {
  if (!existsSync(join(root, version))) {
    throw new Error(`There is no ${version} here: run the command at the root of the project.`);
  }

  const present = [`src/modules/${path}`, `src/routes/${path}.ts`].find((written) => existsSync(join(root, written)));

  if (present !== undefined) {
    throw new Error(`${present} exists already: nothing was written.`);
  }
}

// A version that the project wrote in its own way is left alone, and the person adds the two lines.
function versionFiles({ root, print }: Terminal, names: Names): readonly (readonly [string, string])[] {
  const registered = register(readFileSync(join(root, version), 'utf8'), names);

  if (registered === undefined) {
    print(`Add these lines to ${version}:\n${linesOf(names).join('\n')}`);

    return [];
  }

  return [[version, registered]];
}

function finish({ root, print }: Terminal, paths: readonly string[]): void {
  format(root, paths);
  print(paths.map((path) => `Wrote ${path}`).join('\n'));
}

function makeResource([model = '', ...fields]: readonly string[], terminal: Terminal): void {
  const { root } = terminal;
  const names = namesOf(model);
  const files = resourceFiles(names, parseFields(fields));

  check(root, names);

  const written = [...files, ...versionFiles(terminal, names)];

  written.forEach(([path, content]) => {
    write(root, path, content);
  });
  finish(
    terminal,
    written.map(([path]) => path),
  );
}

function run([action, kind, ...rest]: readonly string[], terminal: Terminal): number {
  if (`${String(action)} ${String(kind)}` !== 'make resource') {
    terminal.print(usage);

    return action === undefined ? 0 : 1;
  }

  makeResource(rest, terminal);

  return 0;
}

/** Runs the command of these words, and returns its exit code. An error is printed, never thrown. */
export function command(words: readonly string[], terminal: Terminal): number {
  try {
    return run(words, terminal);
  } catch (error) {
    terminal.print(error instanceof Error ? error.message : String(error));

    return 1;
  }
}
