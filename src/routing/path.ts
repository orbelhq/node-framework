/** What a parameter of a path takes: `{name}` a text, `{id:int}` an integer from 0, `{key:uuid}` a UUID. */
export type ParameterKind = 'text' | 'int' | 'uuid';

type Written<Path extends string> = Path extends `${string}{${infer Parameter}}${infer Rest}`
  ? Parameter | Written<Rest>
  : never;

type NameOf<Parameter extends string> = Parameter extends `${infer Name}:${string}` ? Name : Parameter;

/** The parameters of a path: `{id:int}` is a number, and any other one a text. */
export type PathParams<Path extends string> = {
  readonly [Parameter in Written<Path> as NameOf<Parameter>]: Parameter extends `${string}:int` ? number : string;
};

/** One part of a path, between two slashes: a fixed text, or a parameter with its name. */
export interface Segment {
  readonly kind: 'fixed' | ParameterKind;
  readonly text: string;
}

const parameterPattern = /^\{(\w+)(?::(int|uuid))?\}$/;

function parseSegment(part: string): Segment {
  const [, name, kind = 'text'] = parameterPattern.exec(part) ?? [];

  return name === undefined ? { kind: 'fixed', text: part } : { kind: kind as ParameterKind, text: name };
}

// A brace outside a whole parameter, or an empty segment, would never match as it is written.
const writtenPattern = /^(\/([^/{}]+|\{\w+(:(int|uuid))?\}))+$/;

function hasRepeats(names: readonly string[]): boolean {
  return new Set(names).size < names.length;
}

/** The segments of a declared path. Throws on a path that could never be matched as it is written. */
export function parsePath(path: string): readonly Segment[] {
  if (!writtenPattern.test(path)) {
    throw new TypeError(
      `The path ${JSON.stringify(path)} is not written as /users/{id:int}, with int, uuid or no type.`,
    );
  }

  const segments = path.split('/').slice(1).map(parseSegment);
  const names = segments.filter(({ kind }) => kind !== 'fixed').map(({ text }) => text);

  if (hasRepeats(names)) {
    throw new TypeError(`The path ${JSON.stringify(path)} names a parameter twice.`);
  }

  return segments;
}

/** The path as OpenAPI and a client write it, without the types: `/users/{id}`. */
export function publicPath(path: string): string {
  return path.replace(/:\w+\}/g, '}');
}

const schemas = {
  text: { type: 'string' },
  int: { type: 'integer', minimum: 0 },
  uuid: { type: 'string', format: 'uuid' },
};

/** The JSON Schema of each parameter of a path, by name. */
export function pathSchemas(path: string): Readonly<Record<string, (typeof schemas)[ParameterKind]>> {
  return Object.fromEntries(
    parsePath(path).flatMap(({ kind, text }) => (kind === 'fixed' ? [] : [[text, schemas[kind]] as const])),
  );
}
