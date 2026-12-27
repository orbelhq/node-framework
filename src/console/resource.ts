import type { DatabaseDriver } from '../database/index.ts';
import { tableWords } from './columns.ts';
import type { Resource } from './document.ts';
import type { Field } from './fields.ts';
import type { Names } from './names.ts';
import { migrationTemplate, resourceTemplates, seedTemplate } from './templates.ts';
import { addDomain, addVersion, domainsOf } from './versions.ts';

type Words = Readonly<Record<string, string>>;

function lines(fields: readonly Field[], line: (field: Field) => string): string {
  return fields.map((field) => `  ${line(field)}`).join('\n');
}

function wordsOf({ names, fields, version }: Resource): Words {
  const changed = fields.find(({ samples: [one, other] }) => one !== other) ?? fields[0];
  const [before, after] = changed.samples;

  return {
    ...names,
    ...tableWords(names.model, fields),
    version: String(version),
    changed: changed.name,
    wrong: before.startsWith('{') ? '[]' : '{}',
    change: `${changed.name}: ${after}`,
    // A field that has one value only leaves the resource as it was.
    late: before === after ? '204' : '412',
    samples: fields.map(({ name, samples }) => `${name}: ${samples[0]}`).join(', '),
    inputs: lines(fields, ({ name, input }) => `${name}: ${input},`),
    stored: lines(fields, ({ name, type }) => `readonly ${name}: ${type};`),
    outputs: lines(fields, ({ name, output }) => `${name}: ${output},`),
  };
}

function render(template: string, words: Words): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, word: string) => String(words[word]));
}

/** The files of a resource, its domain and the test of its routes, by path from the root of the project. */
export function resourceFiles(resource: Resource): ReadonlyMap<string, string> {
  const words = wordsOf(resource);

  return new Map(
    Object.entries(resourceTemplates).map(([path, template]) => [render(path, words), render(template, words)]),
  );
}

/** The name of the migration that creates the table of a resource. */
export function migrationName({ table }: Names): string {
  return `create_${table}`;
}

/** The migration that creates the table of a resource, for this database. */
export function migrationOf({ names, fields }: Resource, { columns }: DatabaseDriver): string {
  const { id, time, quote } = columns;
  const written = fields.map(({ name, column, isNullable }) => {
    const type = column === 'time' ? time : column;

    return `  ${quote}${name}${quote} ${type}${isNullable ? '' : ' NOT NULL'}`;
  });

  return render(migrationTemplate, {
    migration: migrationName(names),
    table: names.table,
    columns: [`  id ${id}`, ...written].join(',\n'),
  });
}

/** The seed of a name in snake_case, which adds no row until its number is given. */
export function seedOf(name: string): string {
  const words = name.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1));

  return render(seedTemplate, { name, model: words.join('') });
}

/** The function of the routes of a resource, which a version lists. */
function routesOf({ variable }: Names): string {
  return `${variable}Routes`;
}

/** `bootstrap/routes.ts` with the resource in its version, which is added when the API does not have it yet. */
export function register(source: string, { names, version }: Resource): string {
  const routes = routesOf(names);
  const listed =
    domainsOf(source, version) === undefined ? addVersion(source, version, routes) : addDomain(source, version, routes);

  return listed.replace(
    /^(?:.*^import [^;]*;\n)?/ms,
    (imports) => `${imports}import { ${routes} } from '../src/${names.path}/${names.file}.routes.ts';\n`,
  );
}
