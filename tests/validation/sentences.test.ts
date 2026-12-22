import { expect, test } from 'bun:test';
import { z } from 'zod';

import { sentenceOf } from '../../src/validation/sentences.ts';

const photo = new File(['abc'], 'photo.gif', { type: 'image/gif' });
const code = { name: 'code', message: 'Mine.' };

const refusals: readonly (readonly [schema: z.ZodType, value: unknown, reason: string])[] = [
  [z.string(), undefined, 'is required'],
  [z.enum(['a', 'b']), undefined, 'is required'],
  [z.string(), null, 'must not be null'],
  [z.string(), 1, 'must be a string'],
  [z.int(), 1.5, 'must be an integer'],
  [z.number(), '1', 'must be a number'],
  [z.boolean(), 'true', 'must be a boolean'],
  [z.array(z.string()), 'a', 'must be an array'],
  [z.object({}), [], 'must be an object'],
  [z.file(), 'a', 'must be a file'],
  [z.map(z.string(), z.string()), 'a', 'must be of type map'],
  [z.string().min(1), '', 'is required'],
  [z.string().min(2), 'a', 'must be at least 2 characters'],
  [z.string().max(2), 'abc', 'must be at most 2 characters'],
  [z.string().length(2), 'abc', 'must be exactly 2 characters'],
  [z.array(z.string()).min(1), [], 'must be at least 1 values'],
  [z.int().min(1), 0, 'must be at least 1'],
  [z.number().positive(), 0, 'must be more than 0'],
  [z.number().lt(5), 5, 'must be less than 5'],
  [z.file().max(2), photo, 'must be at most 2 bytes'],
  [z.file().mime(['image/png']), photo, 'must be of type image/png'],
  [z.enum(['a', 'b']), 'c', 'must be one of: a, b'],
  [z.email(), 'a', 'must be a valid email address'],
  [z.httpUrl(), 'javascript:1', 'must be a valid URL'],
  [z.uuid(), 'a', 'must be a UUID'],
  [z.iso.date(), '2026-02-30', 'must be a date such as 2026-12-31'],
  [z.iso.datetime({ offset: true }), 'a', 'must be a date and time such as 2026-12-31T20:00:00Z'],
  [z.string().regex(/a/), 'b', 'does not have the expected format'],
  [z.int().multipleOf(5), 3, 'must be a multiple of 5'],
  [z.strictObject({}), { a: 1, b: 2 }, 'has unknown fields: a, b'],
  [z.string().refine((text) => text === 'a'), 'b', 'is not valid'],
];

function messages(schema: z.ZodType, value: unknown): readonly string[] {
  const { error } = schema.safeParse(value, { error: sentenceOf });

  return (error?.issues ?? []).map(({ message }) => message);
}

test.each(refusals)('case %#: a wrong value says why', (schema, value, reason) => {
  expect(messages(z.object({ rank: schema }), { rank: value })).toEqual([`The rank field ${reason}.`]);
});

test('a value refused whole is the request body, and an inner one has its path', () => {
  expect(messages(z.object({}), [])).toEqual(['The request body must be an object.']);
  expect(messages(z.object({ tags: z.array(z.int()) }), { tags: [1, 'a'] })).toEqual([
    'The tags.1 field must be an integer.',
  ]);
});

test('the message of the schema goes first', () => {
  expect(messages(z.string().min(5, code.message), code.name)).toEqual([code.message]);
});
