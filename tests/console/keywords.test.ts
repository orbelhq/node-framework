import { expect, test } from 'bun:test';

import type { JsonSchema } from '../../src/validation/index.ts';
import { boundsOf, checkKeywords } from '../../src/console/keywords.ts';

test('the bounds of a schema become the checks of its code', () => {
  expect(boundsOf({ type: 'string', minLength: 1, maxLength: 20 })).toBe('.min(1).max(20)');
  expect(boundsOf({ type: 'number', exclusiveMinimum: 0, multipleOf: 5 })).toBe('.gt(0).multipleOf(5)');
});

test('the limits of a safe integer are not written again', () => {
  expect(boundsOf({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })).toBe('.min(1)');
});

test.each<JsonSchema>([
  { type: 'string', title: 'Name', default: 'a', 'x-order': 1 },
  { type: 'string', format: 'email', pattern: '^.+@.+$' },
  { type: 'object', additionalProperties: {}, propertyNames: { type: 'string' } },
])('a rule that the code follows, or that only describes, is accepted: %j', (schema) => {
  expect(() => {
    checkKeywords(schema);
  }).not.toThrow();
});

test.each<[string, JsonSchema]>([
  ['pattern: "^a$"', { type: 'string', pattern: '^a$' }],
  ['allOf: []', { allOf: [] }],
  ['exclusiveMinimum: true', { minimum: 1, exclusiveMinimum: true }],
  ['additionalProperties: {"type":"string"}', { additionalProperties: { type: 'string' } }],
])('a rule that the code would lose is refused: %s', (rule, schema) => {
  expect(() => {
    checkKeywords(schema);
  }).toThrow(`${rule} is not supported`);
});
