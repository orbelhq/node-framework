import { expect, test } from 'bun:test';

import { boolean, integer, number, type Schema, string } from '../schema/index.ts';
import { parseFields } from './fields.ts';

// The schemas as the generated code writes them.
const written: readonly (readonly [type: string, input: string, schema: Schema<unknown>])[] = [
  ['string', 'string().max(255)', string().max(255)],
  ['email', 'string().email()', string().email()],
  ['url', 'string().url()', string().url()],
  ['uuid', 'string().uuid()', string().uuid()],
  ['date', 'string().date()', string().date()],
  ['datetime', 'string().datetime()', string().datetime()],
  ['integer', 'integer()', integer()],
  ['number', 'number()', number()],
  ['boolean', 'boolean()', boolean()],
];

test('a field knows its type, its schemas and two values', () => {
  expect(parseFields(['in_stock:boolean'])).toEqual([
    { name: 'in_stock', type: 'boolean', input: 'boolean()', output: 'boolean()', samples: ['true', 'false'] },
  ]);
});

test.each(written)('%s is written %s, and its two values pass it', (type, input, schema) => {
  const [field] = parseFields([`a:${type}`]);
  const samples = field.samples.map((sample): unknown => JSON.parse(sample.replaceAll("'", '"')));

  expect(field.input).toBe(input);
  expect(samples.map((sample) => schema.check(sample))).toEqual(samples.map((value) => ({ value })));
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
