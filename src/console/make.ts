import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { type Call, type Change, changed, type Command, type Output, UsageError } from './command.ts';
import { parseDocument, type Resource, resourcesOf, type Refused } from './document.ts';
import { parseFields } from './fields.ts';
import { writeSources } from './files.ts';
import { type Names, namesOf } from './names.ts';
import { register, resourceFiles } from './resource.ts';
import { apiFile, lastVersion, readApi } from './versions.ts';

/** What the project has already of a resource. */
function presentIn(root: string, { names: { path } }: Resource): string | undefined {
  return [`src/${path}`, `tests/unit/${path}`, `tests/feature/${path}.test.ts`].find((written) =>
    existsSync(join(root, written)),
  );
}

function check(root: string, resource: Resource): void {
  const present = presentIn(root, resource);

  if (present !== undefined) {
    throw new Error(`${present} exists already: nothing was written.`);
  }
}

function migrationOf({ table }: Names): string {
  return `With STORAGE_DRIVER=database, create its table: bunx orbel make migration create_${table}`;
}

function writeResource(root: string, resource: Resource): Change {
  check(root, resource);

  const files = resourceFiles(resource);

  writeSources(root, new Map([...files, [apiFile, register(readApi(root), resource)]]));

  return { created: [...files.keys()], updated: [apiFile], next: migrationOf(resource.names) };
}

function makeResource({ root, words: [model = '', ...fields] }: Call): Output {
  const resource = { names: namesOf(model), fields: parseFields(fields) };
  const version = Math.max(1, lastVersion(readApi(root)));

  return changed(writeResource(root, { ...resource, version }));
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
    description:
      'Create a module, its routes listed in the last version: make resource Product name:string price:number',
    run: makeResource,
  },
];
