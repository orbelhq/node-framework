import { expect, test } from 'bun:test';

import type { JsonSchema } from '../../src/validation/index.ts';
import { fieldsOf } from '../../src/console/schema.ts';

/** The code of a required field with this schema. */
function fieldWith(schema: JsonSchema): unknown {
  const [field] = fieldsOf({ properties: { price: schema }, required: ['price'] });

  return field && [field.input, field.output, field.type, ...field.samples];
}

const when = 'z.iso.datetime({ offset: true }).nullable()';
const free = 'z.record(z.string(), z.unknown())';

test.each<[JsonSchema, readonly string[]]>([
  [{ type: 'string', maxLength: 9 }, ['z.string().max(9)', 'z.string()', 'string', "'aaa'", "'bbb'"]],
  [{ type: 'integer', minimum: 1 }, ['z.int().min(1)', 'z.int()', 'number', '1', '2']],
  [{ type: 'number' }, ['z.number()', 'z.number()', 'number', '1.5', '2.5']],
  [{ type: 'boolean' }, ['z.boolean()', 'z.boolean()', 'boolean', 'true', 'false']],
  [
    { type: ['string', 'null'], format: 'date-time' },
    [when, when, 'string | null', "'2026-01-01T00:00:00.000Z'", "'2026-01-02T00:00:00.000Z'"],
  ],
  [
    { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
    ['z.boolean().nullable()', 'z.boolean().nullable()', 'boolean | null', 'true', 'false'],
  ],
  [
    { type: 'boolean', nullable: true },
    ['z.boolean().nullable()', 'z.boolean().nullable()', 'boolean | null', 'true', 'false'],
  ],
  [{ type: 'object' }, [free, free, 'Record<string, unknown>', '{ first: 1 }', '{ second: 2 }']],
])('the schema %j has its code and two values', (schema, code) => {
  expect(fieldWith(schema)).toEqual(code);
});

test('a list repeats its value as often as it must', () => {
  expect(fieldWith({ type: 'array', items: { type: 'integer' }, minItems: 2 })).toEqual([
    'z.array(z.int()).min(2)',
    'z.array(z.int())',
    '(number)[]',
    '[1, 1]',
    '[2, 2]',
  ]);
});

test('an object holds its own fields, with their id', () => {
  const schema = { type: 'object', required: ['id'], properties: { id: { type: 'integer' }, on: { type: 'boolean' } } };
  const code = 'z.object({ id: z.int(), on: z.boolean().optional() })';

  expect(fieldWith(schema)).toEqual([
    code,
    code,
    '{ id: number; on?: boolean | undefined }',
    '{ id: 1, on: true }',
    '{ id: 2, on: false }',
  ]);
});

test('an enum is made of texts, or of numbers', () => {
  const texts = "z.enum(['a', 'b'])";
  const numbers = 'z.literal([1]).nullable()';

  expect(fieldWith({ enum: ['a', 'b'] })).toEqual([texts, texts, "'a' | 'b'", "'a' as const", "'b' as const"]);
  expect(fieldWith({ enum: [1, null] })).toEqual([numbers, numbers, '1 | null', '1 as const', '1 as const']);
});

test('a field that is not required may be left out, and is then stored and shown as null', () => {
  expect(fieldsOf({ properties: { on: { type: 'boolean' } } })).toEqual([
    {
      name: 'on',
      input: 'z.boolean().exactOptional()',
      output: 'z.boolean().nullable()',
      type: 'boolean | null',
      samples: ['true', 'false'],
      column: 'BOOLEAN',
      isNullable: true,
      isOptional: true,
    },
  ]);
});

test.each<[string, JsonSchema]>([
  ['price: the type "file" is not supported', { type: 'file' }],
  ['price: the type undefined is not supported', { type: 'array' }],
  ['price: the format "ipv4" is not supported', { type: 'string', format: 'ipv4' }],
  ['price: a value of several types is not supported', { type: ['string', 'integer'] }],
  ['price: a value of several types is not supported', { type: 'null' }],
  ['price: an enum holds texts or numbers', { enum: [true] }],
  ['price: a list of more than 10 values', { type: 'array', items: { type: 'integer' }, minItems: 11 }],
  ['price: pattern: "a" is not supported', { anyOf: [{ type: 'string', pattern: 'a' }] }],
])('what the code cannot hold is refused: %s', (message, schema) => {
  expect(() => fieldWith(schema)).toThrow(message);
});

test.each<[JsonSchema, string]>([
  [{ type: 'string', maxLength: 80 }, 'VARCHAR(255)'],
  [{ type: 'string' }, 'TEXT'],
  [{ type: 'string', format: 'date-time' }, 'time'],
  [{ type: 'integer' }, 'BIGINT'],
  [{ type: 'number' }, 'DOUBLE PRECISION'],
  [{ enum: ['a', 'b'] }, 'VARCHAR(255)'],
  [{ enum: [1, 2] }, 'DOUBLE PRECISION'],
  [{ type: 'array', items: { type: 'integer' } }, 'JSON'],
  [{ type: 'object' }, 'JSON'],
  [{ type: 'object', properties: { on: { type: 'boolean' } } }, 'JSON'],
])('the schema %j is kept in a column %s', (schema, column) => {
  expect(fieldsOf({ properties: { price: schema }, required: ['price'] })).toMatchObject([
    { column, isNullable: false },
  ]);
  expect(fieldsOf({ properties: { price: { ...schema, nullable: true } }, required: ['price'] })).toMatchObject([
    { column, isNullable: true },
  ]);
});

test('a name that the code cannot carry is refused', () => {
  expect(() => fieldsOf({ properties: { 'in-stock': { type: 'boolean' } } })).toThrow(
    '"in-stock" is no name of a field',
  );
});
