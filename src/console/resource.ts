import type { Resource } from './document.ts';
import type { Field } from './fields.ts';
import { interfaceFiles } from './interface.ts';
import { moduleFiles } from './module.ts';
import type { Names } from './names.ts';
import { testFiles } from './tests.ts';
import { addModule, addVersion, modulesOf } from './versions.ts';

type Words = Readonly<Record<string, string>>;

function lines(fields: readonly Field[], line: (field: Field) => string): string {
  return fields.map((field) => `  ${line(field)}`).join('\n');
}

function wordsOf({ names, fields, version }: Resource): Words {
  const changed = fields.find(({ samples: [one, other] }) => one !== other) ?? fields[0];

  return {
    ...names,
    version: String(version),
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

/** The folder of the modules, or that of their tests, which has the same folders. */
function folderOf(path: string): string {
  return path.endsWith('.test.ts') ? 'tests/unit' : 'src';
}

function inModule(files: Words): Words {
  return Object.fromEntries(
    Object.entries(files).map(([path, template]) => [`${folderOf(path)}/{{path}}/${path}`, template] as const),
  );
}

/** The files of a resource, its module, its routes and their tests, by path from the root of the project. */
export function resourceFiles(resource: Resource): ReadonlyMap<string, string> {
  const words = wordsOf(resource);
  const written = Object.entries({ ...inModule({ ...moduleFiles, ...interfaceFiles }), ...testFiles }).map(
    ([path, template]) => [render(path, words), render(template, words)] as const,
  );

  return new Map(written);
}

/** The function of the routes of a resource, which a version lists. */
export function routesOf({ variable }: Names): string {
  return `${variable}Routes`;
}

/** `routes/api.ts` with the resource in its version, which is added when the API does not have it yet. */
export function register(source: string, { names, version }: Resource): string {
  const routes = routesOf(names);
  const listed =
    modulesOf(source, version) === undefined ? addVersion(source, version, routes) : addModule(source, version, routes);

  return listed.replace(
    /^(?:.*^import [^;]*;\n)?/ms,
    (imports) => `${imports}import { ${routes} } from '#${names.path}';\n`,
  );
}
