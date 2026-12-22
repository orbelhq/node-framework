import { expect, test } from 'bun:test';
import { z } from 'zod';

import { jsonSchemaOf } from '../../src/validation/index.ts';
import { exampleOf } from '../../src/docs/example.ts';

test.each<[string, z.ZodType, unknown]>([
  ['a text', z.string(), 'text'],
  ['a long text', z.string().min(10), 'text text '],
  ['a short text', z.string().max(2), 'te'],
  ['an email', z.email(), 'ada@example.com'],
  ['a number', z.number(), 1],
  ['a number of 5 or more', z.int().min(5), 5],
  ['a number of 0 at most', z.number().max(0), 0],
  ['a boolean', z.boolean(), true],
  ['a default', z.boolean().default(false), false],
  ['an example', z.string().meta({ examples: ['Ada'] }), 'Ada'],
  ['an enum', z.enum(['b', 'a']), 'b'],
  ['a literal', z.literal('x'), 'x'],
  ['a text or null', z.string().nullable(), 'text'],
  ['an alternative', z.union([z.int(), z.string()]), 1],
  ['anything', z.unknown(), null],
  [
    'an object',
    z.object({ tags: z.array(z.string()), free: z.record(z.string(), z.int()) }),
    { tags: ['text'], free: {} },
  ],
])('%s has an example that its schema accepts', (_case, schema, example) => {
  expect(exampleOf(jsonSchemaOf(schema, 'input'))).toEqual(example);
  expect(schema.safeParse(example).success).toBe(true);
});

test('a list of anything has one element', () => {
  expect(exampleOf({ type: 'array' })).toEqual([null]);
});
