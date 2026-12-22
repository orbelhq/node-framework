import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { objectSchemaOf } from '../../src/validation/index.ts';
import { Columns } from '../../src/store/columns.ts';

const Order = z.object({
  id: z.int(),
  paid: z.boolean(),
  total: z.number().nullable(),
  tags: z.array(z.string()),
  address: z.object({ city: z.string() }).optional(),
  placed_at: z.iso.datetime({ offset: true }),
  day: z.iso.date(),
  code: z.union([z.string(), z.int()]),
});

const { driver } = new Database('sqlite::memory:');
const columns = new Columns(objectSchemaOf(Order).properties, driver);

test('a list and an object are written as JSON, and a time in UTC', () => {
  const written = columns.write({ tags: ['a'], address: null, placed_at: '2026-01-01T01:00:00+02:00', total: null });

  expect(written).toEqual({ tags: '["a"]', address: null, placed_at: '2025-12-31T23:00:00.000Z', total: null });
});

test('a column is read as the type of its field, whatever the database gives', () => {
  const row = {
    id: '7',
    paid: 1,
    total: '9.50',
    tags: '["a"]',
    address: { city: 'Oran' },
    day: '2026-01-01',
    code: '1',
  };

  expect(columns.read({ ...row, placed_at: '2026-01-01 10:00:00', note: 'x' })).toEqual({
    ...{ id: 7, paid: true, total: 9.5, tags: ['a'], address: { city: 'Oran' }, day: '2026-01-01', code: '1' },
    placed_at: '2026-01-01T10:00:00.000Z',
  });
});

test('the zone of a time counts', () => {
  const read = (placed_at: string): unknown => columns.read({ placed_at })['placed_at'];

  expect(['2026-01-01 10:00:00+02', '2026-01-01 10:00:00.5+02:00', '2026-01-01T10:00:00Z'].map(read)).toEqual([
    '2026-01-01T08:00:00.000Z',
    '2026-01-01T08:00:00.500Z',
    '2026-01-01T10:00:00.000Z',
  ]);
});

test('NULL is a missing field, unless the field may be null', () => {
  expect(columns.read({ total: null, address: null, paid: false })).toEqual({ total: null, paid: false });
});
