import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { type Call, type Change, changed, type Command, type Output, UsageError } from './command.ts';
import { parseDocument, type Resource, resourcesOf, type Refused } from './document.ts';
import { parseFields } from './fields.ts';
import { writeSources } from './files.ts';
import { type Names, namesOf } from './names.ts';
import { register, resourceFiles, versionCodeOf } from './resource.ts';
import { lastVersion } from './versions.ts';

/** What the project has already of a resource. */
function presentIn(root: string, { names: { path }, version }: Resource): string | undefined {
  const routes = `routes/v${String(version)}/${path}.ts`;

  return [`src/${path}`, routes, `tests/unit/${path}`, `tests/feature/${path}.test.ts`].find((written) =>
    existsSync(join(root, written)),
  );
}

function check(root: string, resource: Resource): void {
  const file = `routes/v${String(resource.version)}.ts`;

  if (!existsSync(join(root, file))) {
    throw new Error(
      `There is no ${file} here: run the command at the root of the project, or first orbel version new.`,
    );
  }

  const present = presentIn(root, resource);

  if (present !== undefined) {
    throw new Error(`${present} exists already: nothing was written.`);
  }
}

// A version that the project wrote in its own way is left alone, and the person adds the code.
function versionWith(
  root: string,
  resource: Resource,
): Pick<Change, 'next'> & { readonly files: ReadonlyMap<string, string> } {
  const file = `routes/v${String(resource.version)}.ts`;
  const code = versionCodeOf(resource);
  const source = register(readFileSync(join(root, file), 'utf8'), code);

  return source === undefined
    ? { files: new Map(), next: `Add this code to ${file}:\n${Object.values(code).join('\n')}` }
    : { files: new Map([[file, source]]), next: '' };
}

function migrationOf({ table }: Names): string {
  return `With STORAGE_DRIVER=database, create its table: bunx orbel make migration create_${table}`;
}

function writeResource(root: string, resource: Resource): Change {
  check(root, resource);

  const files = resourceFiles(resource);
  const updated = versionWith(root, resource);

  writeSources(root, new Map([...files, ...updated.files]));

  return {
    created: [...files.keys()],
    updated: [...updated.files.keys()],
    next: [updated.next, migrationOf(resource.names)].filter(Boolean).join('\n'),
  };
}

function makeResource({ root, words: [model = '', ...fields] }: Call): Output {
  const version = Math.max(1, lastVersion(root));

  return changed(writeResource(root, { names: namesOf(model), fields: parseFields(fields), version }));
}

/** What `make api` did of a `POST`: a change, a module that was there already, or why it did nothing. */
type Made = Change | Refused | { readonly present: string };

function makeOne(root: string, resource: Resource): Made {
  const { names, version } = resource;

  try {
    return presentIn(root, resource) === undefined ? writeResource(root, resource) : { present: names.path };
  } catch (error) {
    return { path: `/v${String(version)}/${names.path}`, reason: (error as Error).message };
  }
}

// What cannot be written is said with its reason, and the command then ends with the code 1.
function reportOf(made: readonly Made[]): Output {
  const changes = made.flatMap((one) => ('created' in one ? [one] : []));
  const skipped = [...new Set(made.flatMap((one) => ('present' in one ? [one.present] : [])))];
  const refused = made.flatMap((one) => ('reason' in one ? [one] : []));
  const { value, text } = changed({
    created: changes.flatMap(({ created }) => created),
    updated: [...new Set(changes.flatMap(({ updated }) => updated))],
    next: changes.map(({ next }) => next).join('\n'),
  });
  const already = skipped.map((path) => `Already there: ${path}`);
  const reasons = refused.map(({ path, reason }) => `Not written: ${path}: ${reason}`);

  return {
    value: { ...value, skipped, refused },
    text: [text, ...already, ...reasons].filter(Boolean).join('\n'),
    code: Math.min(refused.length, 1),
  };
}

function readDocument(root: string, file: string): readonly (Resource | Refused)[] {
  const path = resolve(root, file);

  if (!existsSync(path)) {
    throw new UsageError(`There is no ${file}: orbel make api openapi.json reads an OpenAPI document in JSON.`);
  }

  const found = resourcesOf(parseDocument(readFileSync(path, 'utf8')));

  if (found.length === 0) {
    throw new TypeError(`${file} has no POST /v1/products: a resource is made from the body of such a path.`);
  }

  return found;
}

function makeApi({ root, words: [file = 'openapi.json'] }: Call): Output {
  return reportOf(readDocument(root, file).map((one) => ('reason' in one ? one : makeOne(root, one))));
}

/** The commands that write the code of the project. */
export const makeCommands: readonly Command[] = [
  {
    name: 'make api',
    description: 'Create a module for each POST /v1/products of an OpenAPI document: make api openapi.json',
    run: makeApi,
  },
  {
    name: 'make resource',
    description: 'Create a module and its routes, in the last version: make resource Product name:string price:number',
    run: makeResource,
  },
];
