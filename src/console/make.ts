import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { migrationsFolder, nextMigration } from '../database/index.ts';
import { type Call, type Change, changed, type Command, type Output, UsageError } from './command.ts';
import { parseDocument, type Resource, resourcesOf, type Refused } from './document.ts';
import { parseFields } from './fields.ts';
import { writeSources } from './files.ts';
import { namesOf } from './names.ts';
import { migrationName, migrationOf, register, resourceFiles } from './resource.ts';
import { routesFile, lastVersion, readRoutes } from './versions.ts';

/** What the project has already of a resource. */
function presentIn(root: string, { names: { path } }: Resource): string | undefined {
  return [`src/${path}`, `tests/feature/${path}.test.ts`].find((written) => existsSync(join(root, written)));
}

function writeResource({ root, build }: Call, resource: Resource): Change {
  const present = presentIn(root, resource);

  if (present !== undefined) {
    throw new Error(`${present} exists already: nothing was written.`);
  }

  const migration = nextMigration(join(root, migrationsFolder), migrationName(resource.names));
  const files = new Map([
    ...resourceFiles(resource),
    [`${migrationsFolder}/${migration}`, migrationOf(resource, build().database.driver)],
  ]);

  writeSources(root, new Map([...files, [routesFile, register(readRoutes(root), resource)]]));

  return { created: [...files.keys()], updated: [routesFile], next: 'Create its table: bunx orbel migrate' };
}

function makeResource(call: Call): Output {
  const [model = '', ...fields] = call.words;
  const resource = { names: namesOf(model), fields: parseFields(fields) };
  const version = Math.max(1, lastVersion(readRoutes(call.root)));

  return changed(writeResource(call, { ...resource, version }));
}

/** What `make api` did of a `POST`: a change, a module that was there already, or why it did nothing. */
type Made = Change | Refused | { readonly present: string };

function makeOne(call: Call, resource: Resource): Made {
  const { names, version } = resource;

  try {
    return presentIn(call.root, resource) === undefined ? writeResource(call, resource) : { present: names.path };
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
    next: changes[0]?.next ?? '',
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

function makeApi(call: Call): Output {
  const [file = 'openapi.json'] = call.words;

  return reportOf(readDocument(call.root, file).map((one) => ('reason' in one ? one : makeOne(call, one))));
}

/** The commands that write the code of the project. */
export const makeCommands: readonly Command[] = [
  {
    name: 'make api',
    description: 'Create a domain for each POST /v1/products of an OpenAPI document: make api openapi.json',
    run: makeApi,
  },
  {
    name: 'make resource',
    description:
      'Create a domain and its table, routed by the last version: make resource Product name:string price:number',
    run: makeResource,
  },
];
