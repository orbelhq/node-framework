import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Call, type Change, changed, type Command, type Output } from './command.ts';
import { parseFields } from './fields.ts';
import { writeSources } from './files.ts';
import { type Names, namesOf } from './names.ts';
import { linesOf, register, resourceFiles } from './resource.ts';

const version = 'routes/v1.ts';

function check(root: string, { path }: Names): void {
  if (!existsSync(join(root, version))) {
    throw new Error(`There is no ${version} here: run the command at the root of the project.`);
  }

  const present = [`src/${path}`, `routes/${path}.ts`].find((written) => existsSync(join(root, written)));

  if (present !== undefined) {
    throw new Error(`${present} exists already: nothing was written.`);
  }
}

// A version that the project wrote in its own way is left alone, and the person adds the two lines.
function versionWith(
  root: string,
  names: Names,
): Pick<Change, 'next'> & { readonly files: ReadonlyMap<string, string> } {
  const source = register(readFileSync(join(root, version), 'utf8'), names);

  return source === undefined
    ? { files: new Map(), next: `Add these lines to ${version}:\n${linesOf(names).join('\n')}` }
    : { files: new Map([[version, source]]), next: '' };
}

function migrationOf({ table }: Names): string {
  return `bunx orbel make migration create_${table}`;
}

function makeResource({ root, words: [model = '', ...fields] }: Call): Output {
  const names = namesOf(model);
  const files = resourceFiles(names, parseFields(fields));

  check(root, names);

  const updated = versionWith(root, names);

  writeSources(root, new Map([...files, ...updated.files]));

  const next = [updated.next, `With STORAGE_DRIVER=database, create its table: ${migrationOf(names)}`];

  return changed({
    created: [...files.keys()],
    updated: [...updated.files.keys()],
    next: next.filter(Boolean).join('\n'),
  });
}

/** The commands that write the code of the project. */
export const makeCommands: readonly Command[] = [
  {
    name: 'make resource',
    description: 'Create a module and its routes: make resource Product name:string price:number',
    run: makeResource,
  },
];
