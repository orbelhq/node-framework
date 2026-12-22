import type { Field } from './fields.ts';
import { interfaceFiles } from './interface.ts';
import { moduleFiles } from './module.ts';
import type { Names } from './names.ts';
import { routesFiles } from './routes.ts';

type Words = Readonly<Record<string, string>>;

function lines(fields: readonly Field[], line: (field: Field) => string): string {
  return fields.map((field) => `  ${line(field)}`).join('\n');
}

function wordsOf(names: Names, fields: readonly [Field, ...Field[]]): Words {
  const changed = fields.find(({ samples: [one, other] }) => one !== other) ?? fields[0];

  return {
    ...names,
    changed: changed.name,
    wrong: changed.samples[0].startsWith('{') ? '[]' : '{}',
    change: `${changed.name}: ${changed.samples[1]}`,
    required: fields.flatMap(({ name, isRequired }) => (isRequired ? `'${name}'` : [])).join(', '),
    samples: fields.map(({ name, samples }) => `${name}: ${samples[0]}`).join(', '),
    inputs: lines(fields, ({ name, input }) => `${name}: ${input},`),
    outputs: lines(fields, ({ name, output }) => `${name}: ${output},`),
  };
}

function render(template: string, words: Words): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, word: string) => String(words[word]));
}

function inModule(files: Words): Words {
  return Object.fromEntries(
    Object.entries(files).map(([path, template]) => [`src/{{path}}/${path}`, template] as const),
  );
}

/** The files of a resource, its module and its routes, by path from the root of the project. */
export function resourceFiles(names: Names, fields: readonly [Field, ...Field[]]): ReadonlyMap<string, string> {
  const words = wordsOf(names, fields);
  const written = Object.entries({ ...inModule({ ...moduleFiles, ...interfaceFiles }), ...routesFiles }).map(
    ([path, template]) => [render(path, words), render(template, words)] as const,
  );

  return new Map(written);
}

// The last import of the file, on one line or more, and the function that declares the routes, up to its closing brace.
const versionPattern =
  /^(.*^import [^;]*;\n)(.*^export function v\d+\(router: Router, app: App\)[^\n]*\n.*?)(^\}.*)$/ms;

/** The lines that add a resource to a version: its import, and the call that declares its routes. */
export function linesOf({ variable, path }: Names): readonly [imported: string, called: string] {
  return [`import { ${variable}Routes } from './${path}.ts';`, `  ${variable}Routes(router, app);`];
}

/** The file of a version with the routes of the resource; `undefined` when the file is not written as expected. */
export function register(source: string, names: Names): string | undefined {
  const [imported, called] = linesOf(names);
  const written = source.replace(
    versionPattern,
    (_match, before: string, body: string, end: string) => `${before}${imported}\n${body}${called}\n${end}`,
  );

  return written === source ? undefined : written;
}
