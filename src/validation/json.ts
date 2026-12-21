import { z } from 'zod';

/** A JSON Schema (draft 2020-12), as OpenAPI 3.1 embeds it. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** The JSON Schema of an object: its fields, by name. */
export interface ObjectJsonSchema extends JsonSchema {
  readonly properties: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
}

/**
 * The JSON Schema of what a schema reads (`input`) or gives (`output`). Throws for a schema that JSON cannot describe,
 * such as `z.date()`, and for one that refers to another by its id or to itself.
 */
export function jsonSchemaOf(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  const { $defs, ...described } = z.toJSONSchema(schema, { io, cycles: 'throw' });

  if ($defs !== undefined) {
    throw new TypeError('A schema with an id in its meta() is not supported: describe it in place.');
  }

  // The document that embeds it names the dialect.
  return Object.fromEntries(Object.entries(described).filter(([key]) => key !== '$schema'));
}

/** The JSON Schema of an object that a request holds. Throws for a schema of anything else. */
export function objectSchemaOf(schema: z.ZodType): ObjectJsonSchema {
  const json = jsonSchemaOf(schema, 'input');

  if (!isObject(json)) {
    throw new TypeError('This schema must be an object: z.object({ ... }).');
  }

  return json;
}

/** Whether a JSON Schema is the one of an object with declared fields. */
export function isObject(json: JsonSchema): json is ObjectJsonSchema {
  return json['type'] === 'object' && 'properties' in json;
}

function partsOf({ items: elements, anyOf }: JsonSchema): readonly JsonSchema[] {
  return [elements, anyOf].flat().filter((part): part is JsonSchema => part !== undefined);
}

/** Every schema that a value of this one may follow: itself, its alternatives and the elements of its list. */
export function alternativesOf(json: JsonSchema): readonly JsonSchema[] {
  return [json, ...partsOf(json).flatMap(alternativesOf)];
}

/** Whether a body holds a file in one of its fields: it is then sent as a form, not as JSON. */
export function hasFile(json: JsonSchema): json is ObjectJsonSchema {
  return isObject(json) && Object.values(json.properties).flatMap(alternativesOf).some(isFile);
}

function isFile({ format }: JsonSchema): boolean {
  return format === 'binary';
}
