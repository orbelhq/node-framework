import type { DatabaseDriver } from '../database/index.ts';
import { tableWords } from './columns.ts';
import type { Resource } from './document.ts';
import type { Field } from './fields.ts';
import type { Names } from './names.ts';
import { migrationTemplate, resourceTemplates, seedTemplate } from './templates.ts';

type Words = Readonly<Record<string, string>>;

function lines(fields: readonly Field[], line: (field: Field) => string): string {
  return fields.map((field) => `  ${line(field)}`).join('\n');
}

// The entry of version 1 has no suffix.
function versionWords({ variable }: Names, version: number): Words {
  return { version: String(version), entry: `${variable}Routes${version === 1 ? '' : `V${String(version)}`}` };
}

function wordsOf({ names, fields, version }: Resource): Words {
  const changed = fields.find(({ samples: [one, other] }) => one !== other) ?? fields[0];
  const [before, after] = changed.samples;

  return {
    ...names,
    ...tableWords(names.model, fields),
    ...versionWords(names, version),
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
