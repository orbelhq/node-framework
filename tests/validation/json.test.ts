import { expect, test } from 'bun:test';
import { z } from 'zod';

import { alternativesOf, hasFile, isObject, jsonSchemaOf, objectSchemaOf } from '../../src/validation/json.ts';

const Photo = z.object({ title: z.string().max(80), photo: z.file().mime(['image/png', 'image/gif']) });

test('a schema is described as it is read, or as it is given', () => {
  const Rank = z.object({ rank: z.number().default(1) });
  const properties = { rank: { type: 'number', default: 1 } };

  expect(jsonSchemaOf(Rank, 'input')).toEqual({ type: 'object', properties });
  expect(jsonSchemaOf(Rank, 'output')).toMatchObject({ type: 'object', properties, required: ['rank'] });
});

test('a schema that JSON cannot describe where it stands is refused', () => {
  const day = (): unknown => jsonSchemaOf(z.object({ day: z.date() }), 'input');
  const named = (): unknown => jsonSchemaOf(z.object({ user: z.object({}).meta({ id: 'User' }) }), 'input');

  expect(day).toThrow('Date cannot be represented');
  expect(named).toThrow('describe it in place');
});

test('a query is an object', () => {
  const read = (): unknown => objectSchemaOf(z.array(z.string()));

  expect(read).toThrow('must be an object');
  expect(objectSchemaOf(Photo).required).toEqual(['title', 'photo']);
  expect(isObject(jsonSchemaOf(z.record(z.string(), z.string()), 'input'))).toBe(false);
});

test('a body with a file is a form, whether the file is alone, optional or in a list', () => {
  const bodies = [Photo, Photo.partial(), z.object({ more: z.array(z.file()) }), z.object({ a: z.string() })];

  expect([...bodies, z.array(z.string())].map((body) => hasFile(jsonSchemaOf(body, 'input')))).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
});

test('the alternatives of a schema are all found', () => {
  const types = alternativesOf(jsonSchemaOf(z.array(z.int()).nullable(), 'input')).map(({ type }) => type);

  expect(types.toSorted()).toEqual(['array', 'integer', 'null', undefined]);
});
