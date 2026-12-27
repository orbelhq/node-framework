import { expect, test } from 'bun:test';
import { z } from 'zod';

import { parseFields } from '../../src/console/fields.ts';

// The schemas as the generated code writes them.
const written: readonly (readonly [type: string, input: string, schema: z.ZodType])[] = [
  ['string', 'z.string().min(1).max(255)', z.string().min(1).max(255)],
  ['email', 'z.email().max(254)', z.email().max(254)],
  ['url', 'z.httpUrl()', z.httpUrl()],
  ['uuid', 'z.uuid()', z.uuid()],
  ['date', 'z.iso.date()', z.iso.date()],
  ['datetime', 'z.iso.datetime({ offset: true })', z.iso.datetime({ offset: true })],
  ['integer', 'z.int()', z.int()],
  ['number', 'z.number()', z.number()],
  ['boolean', 'z.boolean()', z.boolean()],
];

test('a field knows its schemas and two values', () => {
  expect(parseFields(['in_stock:boolean'])).toEqual([
    {
      name: 'in_stock',
      input: 'z.boolean()',
      output: 'z.boolean()',
      type: 'boolean',
      samples: ['true', 'false'],
      column: 'BOOLEAN',
      isNullable: false,
      isOptional: false,
    },
  ]);
});

test.each(written)('%s is written %s, and its two values pass it', (type, input, schema) => {
  const [field] = parseFields([`a:${type}`]);
  const samples = field.samples.map((sample): unknown => JSON.parse(sample.replaceAll("'", '"')));

  expect(field.input).toBe(input);
  expect(samples.map((sample) => schema.parse(sample))).toEqual(samples);
});

test.each([
  [[], 'Give one field or more'],
  [['name'], 'as name:type, with string, email'],
  [['string'], 'as name:type, with string, email'],
  [['name:text'], 'as name:type, with string, email'],
  [['id:integer'], 'is no name of a field'],
  [['inStock:boolean'], 'is no name of a field'],
  [[`a${'b'.repeat(40)}:string`], 'is no name of a field'],
  [["a'b:string"], 'is no name of a field'],
  [['name:string', 'name:email'], 'Two fields have the same name'],
])('%j is refused', (given, message) => {
  const call = (): unknown => parseFields(given);

  expect(call).toThrow(message);
});
