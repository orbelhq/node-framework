import { applicationFiles } from './application.ts';
import type { Field } from './fields.ts';
import { interfaceFiles } from './interface.ts';
import type { Names } from './names.ts';
import { routesFiles } from './routes.ts';

type Words = Readonly<Record<string, string>>;

// The functions that a list of schemas calls: `string().max(255)` calls `string`.
function importsOf(schemas: readonly string[], more: readonly string[]): string {
  const called = schemas.map((schema) => schema.replace(/\(.*/s, ''));

  return [...more, ...[...new Set(called)].sort()].join(', ');
}

function lines(fields: readonly Field[], line: (field: Field) => string): string {
  return fields.map((field) => `  ${line(field)}`).join('\n');
}

function wordsOf(names: Names, fields: readonly [Field, ...Field[]]): Words {
  const [first] = fields;
  const inputs = fields.map(({ input }) => input);
  const outputs = fields.map(({ output }) => output);

  return {
    ...names,
    firstField: first.name,
    change: `${first.name}: ${first.samples[1]}`,
    samples: fields.map(({ name, samples }) => `${name}: ${samples[0]}`).join(', '),
    inputs: lines(fields, ({ name, input }) => `${name}: ${input},`),
    outputs: lines(fields, ({ name, output }) => `${name}: ${output},`),
    types: lines(fields, ({ name, type }) => `readonly ${name}: ${type};`),
    inputImports: importsOf([...inputs, 'object', 'oneOf'], ['type Infer']),
    outputImports: importsOf([...outputs, 'integer', 'object'], []),
  };
}

function render(template: string, words: Words): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, word: string) => String(words[word]));
}

function inModule(files: Words): Words {
  return Object.fromEntries(
    Object.entries(files).map(([path, template]) => [`src/modules/{{path}}/${path}`, template] as const),
  );
}

/** The files of a resource, its module and its routes, by path from the root of the project. */
export function resourceFiles(names: Names, fields: readonly [Field, ...Field[]]): ReadonlyMap<string, string> {
  const words = wordsOf(names, fields);
  const written = Object.entries({ ...inModule({ ...applicationFiles, ...interfaceFiles }), ...routesFiles }).map(
    ([path, template]) => [render(path, words), render(template, words)] as const,
  );

  return new Map(written);
}

// The last import of the file, on one line or more, and the function that declares the routes, up to its closing brace.
const versionPattern =
  /^(.*^import [^;]*;\n)(.*^export function v1\(router: Router, database: Database\)[^\n]*\n.*?)(^\}.*)$/ms;

/** The lines that add a resource to a version: its import, and the call that declares its routes. */
export function linesOf({ variable, path }: Names): readonly [imported: string, called: string] {
  return [`import { ${variable}Routes } from './${path}.ts';`, `  ${variable}Routes(router, database);`];
}

/** Version 1 of the API with the routes of the resource; `undefined` when the file is not written as expected. */
export function register(source: string, names: Names): string | undefined {
  const [imported, called] = linesOf(names);
  const written = source.replace(
    versionPattern,
    (_match, before: string, body: string, end: string) => `${before}${imported}\n${body}${called}\n${end}`,
  );

  return written === source ? undefined : written;
}
