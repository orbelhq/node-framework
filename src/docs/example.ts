import type { JsonSchema } from '../validation/index.ts';

const formats: ReadonlyMap<unknown, string> = new Map([
  ['email', 'ada@example.com'],
  ['uri', 'https://example.com'],
  ['uuid', '0b0e7c1e-52b1-4a50-9d0e-0c5d5c9f0a01'],
  ['date', '2026-12-31'],
  ['date-time', '2026-12-31T12:00:00Z'],
]);

function numberOf({ minimum, maximum }: JsonSchema): number {
  return Math.min(Math.max(1, Number(minimum ?? 1)), Number(maximum ?? 1));
}

function plainText({ minLength, maxLength }: JsonSchema): string {
  return 'text'.padEnd(Number(minLength ?? 0), ' text').slice(0, Number(maxLength ?? Infinity));
}

function textOf(schema: JsonSchema): string {
  return formats.get(schema['format']) ?? plainText(schema);
}

function objectOf({ properties = {} }: JsonSchema): unknown {
  const fields = Object.entries(properties as Readonly<Record<string, JsonSchema>>);

  return Object.fromEntries(fields.map(([name, schema]) => [name, exampleOf(schema)]));
}

const examples: Readonly<Record<string, (schema: JsonSchema) => unknown>> = {
  string: textOf,
  integer: numberOf,
  number: numberOf,
  boolean: () => true,
  array: ({ items: element = {} }) => [exampleOf(element as JsonSchema)],
  object: objectOf,
};

// What the schema says by itself: its example, its default, or the first of its values.
function valuesOf({ examples: given, default: usual, const: only, enum: values }: JsonSchema): readonly unknown[] {
  return [given, [usual], [only], values].flatMap((some) => (Array.isArray(some) ? some : []) as readonly unknown[]);
}

// A value that may be null starts as the other one: the null comes last.
function writtenOf(schema: JsonSchema): unknown {
  const [type] = [schema['type']].flat();
  const write = examples[String(type)];

  return write ? write(schema) : null;
}

function firstOf(schema: JsonSchema): JsonSchema {
  return [schema['anyOf'] ?? schema].flat()[0] as JsonSchema;
}

/** A value that follows a schema, to start from: its example, its default, or a plain value of its type. */
export function exampleOf(given: JsonSchema): unknown {
  const schema = firstOf(given);
  const said = valuesOf(schema).find((value) => value !== undefined);

  return said === undefined ? writtenOf(schema) : said;
}
