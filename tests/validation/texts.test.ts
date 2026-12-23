import { expect, test } from 'bun:test';
import { z } from 'zod';

import { objectSchemaOf } from '../../src/validation/json.ts';
import { FieldsReader, type Sent } from '../../src/validation/texts.ts';

function read(schema: z.ZodType, ...sent: readonly Sent[]): unknown {
  return new FieldsReader(objectSchemaOf(z.object({ field: schema }))).read(() => sent)['field'];
}

test('a number is written as in JSON', () => {
  const refused = ['0x10', '01', '+1', '.5', '1.', ' 1', ''];

  expect(['-1.5', '12', '1e3', '2.5E-1'].map((text) => read(z.number(), text))).toEqual([-1.5, 12, 1000, 0.25]);
  expect(refused.map((text) => read(z.number(), text))).toEqual(refused);
});

test('an integer has neither a fraction nor an exponent', () => {
  const refused = ['1.0', '1e3', '01'];

  expect(['0', '-7'].map((text) => read(z.int(), text))).toEqual([0, -7]);
  expect(refused.map((text) => read(z.int(), text))).toEqual(refused);
});

test('a boolean is written true or false', () => {
  expect(['true', 'false', '1', 'yes'].map((text) => read(z.boolean(), text))).toEqual([true, false, '1', 'yes']);
});

test('an optional, nullable or default field is read as the field itself', () => {
  const rank = z.int().min(1);

  expect([rank.optional(), rank.nullable(), rank.default(2)].map((schema) => read(schema, '3'))).toEqual([3, 3, 3]);
});

test('a text stays a text, even where a number is possible too', () => {
  expect([read(z.string(), '12'), read(z.union([z.int(), z.string()]), '12'), read(z.any(), '1')]).toEqual([
    '12',
    '12',
    '1',
  ]);
});

test('a repeated key is a list, and the last value counts anywhere else', () => {
  expect([read(z.array(z.int()), '1', 'a'), read(z.array(z.string()), 'a'), read(z.int(), '1', '2')]).toEqual([
    [1, 'a'],
    ['a'],
    2,
  ]);
});

test('a file stays a file, and a field that was not sent is left out', () => {
  const photo = new File(['abc'], 'photo.png');

  expect(read(z.file(), photo)).toBe(photo);
  expect(new FieldsReader(objectSchemaOf(z.object({ a: z.string() }))).read(() => [])).toEqual({});
});
