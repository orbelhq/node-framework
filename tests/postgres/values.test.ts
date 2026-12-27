import { expect, test } from 'bun:test';
import { type PoolClient, type QueryConfig, types } from 'pg';

import { type Clients, textParsers, uniform } from '../../src/postgres/values.ts';

const { BOOL, DATE, INT8, TIMESTAMP, TIMESTAMPTZ } = types.builtins;

/** What a client is asked for a query of Orbel. */
async function askedFor(parameters: readonly unknown[]): Promise<QueryConfig> {
  const asked: QueryConfig[] = [];
  const client = { query: (query: QueryConfig) => asked.push(query), release: () => undefined };
  const pool: Clients = {
    connect: () => Promise.resolve(client as unknown as PoolClient),
    end: () => Promise.resolve(),
    options: {},
  };

  await (await uniform(pool).connect()).query('SELECT 1', parameters);

  return asked[0] ?? { text: '' };
}

const time = '2026-01-01 10:00:00+02';

test.each([
  [TIMESTAMPTZ, time, '2026-01-01T08:00:00.000Z'],
  [TIMESTAMP, '2026-01-01 10:00:00', '2026-01-01T10:00:00.000Z'],
  [DATE, '2026-01-01', '2026-01-01'],
  [INT8, '7', 7],
  [INT8, '9007199254740993', '9007199254740993'],
  [BOOL, 't', true],
])('a query reads the type %i of %s as %j', async (type, text, value) => {
  const { types: parsers } = await askedFor([]);

  expect((parsers?.getTypeParser(type) as (text: string) => unknown)(text)).toBe(value);
});

test('a time is written in UTC, and the other values as they are', async () => {
  const { values } = await askedFor([new Date('2026-01-01T10:00:00Z'), [1], null]);

  expect(values).toEqual(['2026-01-01T10:00:00.000Z', [1], null]);
});

test('an ORM reads the text of a time and of a large integer', () => {
  const read = [TIMESTAMPTZ, INT8].map((type) => (textParsers.getTypeParser(type) as (text: string) => unknown)('7'));

  expect(read).toEqual(['7', '7']);
});
