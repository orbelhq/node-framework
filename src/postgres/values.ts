import type { PostgresPool, PostgresPoolClient } from 'kysely';
import { type PoolClient, type QueryConfig, types } from 'pg';

import { instantOf } from '../database/index.ts';

type Parse = (text: string) => unknown;
type Parsers = NonNullable<QueryConfig['types']>;

const { DATE, INT8, TIMESTAMP, TIMESTAMPTZ } = types.builtins;

function asText(value: string): string {
  return value;
}

/** A whole number, or its text when JavaScript would round it. */
function wholeOf(text: string): number | string {
  const whole = Number(text);

  return Number.isSafeInteger(whole) ? whole : text;
}

function parsersOf(own: ReadonlyMap<number, Parse>): Parsers {
  return { getTypeParser: (type, format) => own.get(type) ?? (types.getTypeParser(type, format) as Parse) };
}

/**
 * What a lent client reads. A date is no moment, and a time without a zone is in UTC: `pg` would read both in the time
 * zone of the server.
 */
export const textParsers = parsersOf(
  new Map([
    [DATE, asText],
    [TIMESTAMP, asText],
    [TIMESTAMPTZ, asText],
  ]),
);

const uniformParsers = parsersOf(
  new Map<number, Parse>([
    [DATE, asText],
    [INT8, wholeOf],
    [TIMESTAMP, instantOf],
    [TIMESTAMPTZ, instantOf],
  ]),
);

// In UTC: `pg` writes a time in the zone of the server, that a column without a zone would keep.
function toInput(value: unknown): unknown {
  return value instanceof Date ? value.toISOString() : value;
}

/** What gives the clients of `pg`: its pool, or what stands before it. */
export interface Clients extends Omit<PostgresPool, 'connect'> {
  readonly connect: () => Promise<PoolClient>;
}

function uniformOf(client: PoolClient): PostgresPoolClient {
  const query = (text: string, parameters: readonly unknown[]): Promise<unknown> =>
    client.query({ text, values: parameters.map(toInput), types: uniformParsers });

  return { query: query as PostgresPoolClient['query'], release: client.release.bind(client) };
}

/**
 * The clients of a pool, whose queries read what those of the other databases do: a time as a text in UTC, and a large
 * integer as a number. An ORM gets the client itself, whose values it converts its own way.
 */
export function uniform(pool: Clients): PostgresPool {
  return { ...pool, connect: async () => uniformOf(await pool.connect()), end: pool.end.bind(pool) };
}
