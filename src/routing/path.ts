type Names<Path extends string> = Path extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never;

/** The parameters of a path: `{id}` and any `{..._id}` are integers, any other one is a text. */
export type PathParams<Path extends string> = {
  readonly [Name in Names<Path>]: Name extends 'id' | `${string}_id` ? number : string;
};

/** One part of a path, between two slashes: a fixed text, or a parameter with a name. */
export interface Segment {
  readonly kind: 'fixed' | 'integer' | 'text';
  readonly text: string;
}

function parameterKind(name: string): 'integer' | 'text' {
  return /(^|_)id$/.test(name) ? 'integer' : 'text';
}

function parseSegment(part: string): Segment {
  const name = /^\{(\w+)\}$/.exec(part)?.[1];

  return name === undefined ? { kind: 'fixed', text: part } : { kind: parameterKind(name), text: name };
}

// A brace outside a whole parameter, or an empty segment, would never match as it is written.
const writtenPattern = /^(\/([^/{}]+|\{\w+\}))+$/;

function hasRepeats(names: readonly string[]): boolean {
  return new Set(names).size < names.length;
}

/** The segments of a declared path. Throws on a path that could never be matched as it is written. */
export function parsePath(path: string): readonly Segment[] {
  if (!writtenPattern.test(path)) {
    throw new TypeError(`The path ${JSON.stringify(path)} is not written as /users/{id}.`);
  }

  const segments = path.split('/').slice(1).map(parseSegment);
  const names = segments.filter(({ kind }) => kind !== 'fixed').map(({ text }) => text);

  if (hasRepeats(names)) {
    throw new TypeError(`The path ${JSON.stringify(path)} names a parameter twice.`);
  }

  return segments;
}
