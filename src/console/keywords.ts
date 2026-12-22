import type { JsonSchema } from '../validation/index.ts';

/** The type of a field for each format of JSON Schema that has one. */
export const formats: ReadonlyMap<unknown, string> = new Map([
  ['email', 'email'],
  ['uri', 'url'],
  ['uuid', 'uuid'],
  ['date', 'date'],
  ['date-time', 'datetime'],
]);

// The checks that Zod writes in a call, by the keyword that asks for them.
const checks: ReadonlyMap<string, string> = new Map([
  ['minLength', 'min'],
  ['maxLength', 'max'],
  ['minimum', 'min'],
  ['maximum', 'max'],
  ['exclusiveMinimum', 'gt'],
  ['exclusiveMaximum', 'lt'],
  ['multipleOf', 'multipleOf'],
  ['minItems', 'min'],
  ['maxItems', 'max'],
]);

// The keywords that the code follows, then those that only describe a value.
const followed = ['type', 'enum', 'format', 'anyOf', 'nullable', 'items', 'properties', 'required'];
const descriptive = ['title', 'description', 'default', 'example', 'examples', 'deprecated', 'readOnly', 'writeOnly'];
const always: ReadonlySet<string> = new Set([...followed, ...descriptive, '$comment', '$schema']);

function isOneOf(...accepted: readonly unknown[]): (value: unknown) => boolean {
  const written = accepted.map((value) => JSON.stringify(value));

  return (value) => written.includes(JSON.stringify(value));
}

// The keywords that are followed only as they are written here.
const limited: ReadonlyMap<string, (value: unknown, schema: JsonSchema) => boolean> = new Map([
  ...[...checks.keys()].map((keyword) => [keyword, Number.isFinite] as const),
  ['additionalProperties', isOneOf(true, false, {})],
  ['propertyNames', isOneOf({ type: 'string' })],
  // The pattern of a known format says nothing more than the format.
  ['pattern', (_pattern: unknown, { format }: JsonSchema) => formats.has(format)],
]);

function isFollowed(schema: JsonSchema, keyword: string): boolean {
  const isAccepted = limited.get(keyword);

  return isAccepted === undefined
    ? always.has(keyword) || keyword.startsWith('x-')
    : isAccepted(schema[keyword], schema);
}

/** A rule that the code would not follow is refused: it is never left out in silence. */
export function checkKeywords(schema: JsonSchema): void {
  const unknown = Object.keys(schema).find((keyword) => !isFollowed(schema, keyword));

  if (unknown !== undefined) {
    throw new TypeError(`${unknown}: ${JSON.stringify(schema[unknown])} is not supported`);
  }
}

// A safe integer is what `z.int()` checks by itself.
function isBound(value: unknown): value is number {
  return Number.isFinite(value) && Math.abs(Number(value)) !== Number.MAX_SAFE_INTEGER;
}

/** The checks of a schema, such as `.min(1).max(20)`. */
export function boundsOf(schema: JsonSchema): string {
  return [...checks]
    .filter(([keyword]) => isBound(schema[keyword]))
    .map(([keyword, method]) => `.${method}(${String(schema[keyword])})`)
    .join('');
}
