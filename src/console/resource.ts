import type { Resource } from './document.ts';
import type { Field } from './fields.ts';
import { interfaceFiles } from './interface.ts';
import { moduleFiles } from './module.ts';
import { routesFiles, routesFunction } from './routes.ts';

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

/** The files of a resource, its module, its tests and the test of its routes, by path from the root of the project. */
export function resourceFiles(resource: Resource): ReadonlyMap<string, string> {
  const words = wordsOf(resource);
  const written = Object.entries({ ...inModule({ ...moduleFiles, ...interfaceFiles }), ...routesFiles }).map(
    ([path, template]) => [render(path, words), render(template, words)] as const,
  );

  return new Map(written);
}

/** What a version holds of a resource: its import, the call that declares its routes, and the functions that do it. */
export interface VersionCode {
  readonly imported: string;
  readonly called: string;
  readonly declared: string;
}

export function versionCodeOf(resource: Resource): VersionCode {
  const { variable, path } = resource.names;

  return {
    imported: `import * as ${variable} from '#${path}';`,
    called: `  ${variable}Routes(router, app);`,
    declared: render(routesFunction, wordsOf(resource)),
  };
}

// The last import of the file, on one line or more, and the function that declares the routes, up to its closing brace.
const versionPattern =
  /^(.*^import [^;]*;\n)(.*^export function v\d+\(router: Router, app: App\)[^\n]*\n.*?)(^\}.*)$/ms;

/** The file of a version with the routes of the resource; `undefined` when the file is not written as expected. */
export function register(source: string, { imported, called, declared }: VersionCode): string | undefined {
  const written = source.replace(
    versionPattern,
    (_match, before: string, body: string, end: string) => `${before}${imported}\n${body}${called}\n${end}${declared}`,
  );

  return written === source ? undefined : written;
}
