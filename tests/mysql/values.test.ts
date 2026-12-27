import type { MysqlPool, MysqlPoolConnection } from 'kysely';
import { expect, test } from 'bun:test';

import { toTime, uniform } from '../../src/mysql/values.ts';

interface Query {
  readonly sql: string;
  readonly values: readonly unknown[];
  readonly typeCast: (field: object, next: () => unknown) => unknown;
}

/** A pool that gives a connection, or fails, and what this connection is asked. */
function poolOf(asked: Query[], error?: Error): MysqlPool {
  const method = (): void => undefined;
  const connection = {
    config: {},
    threadId: 7,
    query: (query: Query) => asked.push(query),
    connect: method,
    destroy: method,
    release: method,
  };

  return {
    end: method,
    getConnection: (give) => {
      give(error, (error ? undefined : connection) as unknown as MysqlPoolConnection);
    },
  };
}

function connectionOf(pool: MysqlPool): MysqlPoolConnection | undefined {
  const given: (MysqlPoolConnection | undefined)[] = [];

  pool.getConnection((_error, connection) => given.push(connection));

  return given[0];
}

/** What a column of this type reads of a text. */
function readOf(field: object, text: string | null): unknown {
  const asked: Query[] = [];

  connectionOf(uniform(poolOf(asked)))?.query('SELECT 1', []);

  return asked[0]?.typeCast({ ...field, string: () => text }, () => 'as it is');
}

test.each([
  [{ type: 'TINY', length: 1 }, '1', true],
  [{ type: 'TINY', length: 1 }, '0', false],
  [{ type: 'TINY', length: 1 }, null, null],
  [{ type: 'TINY', length: 4 }, '1', 'as it is'],
  [{ type: 'DATETIME', length: 23 }, '2026-01-01 10:00:00.000', '2026-01-01T10:00:00.000Z'],
  [{ type: 'TIMESTAMP', length: 19 }, '2026-01-01 10:00:00', '2026-01-01T10:00:00.000Z'],
  [{ type: 'BLOB', length: 99, extendedFormat: 'json' }, '["a"]', ['a']],
  [{ type: 'BLOB', length: 99 }, '["a"]', 'as it is'],
])('a column %j reads %j as %j', (field, text, value) => {
  expect(readOf(field, text)).toEqual(value);
});

test('a time is written as MySQL takes it, and the other values as they are', () => {
  const asked: Query[] = [];

  connectionOf(uniform(poolOf(asked)))?.query('SELECT ?', [new Date('2026-01-01T10:00:00Z'), 'a', null]);
  expect(asked).toMatchObject([{ sql: 'SELECT ?', values: ['2026-01-01 10:00:00.000', 'a', null] }]);
  expect(toTime('2026-12-22T10:00:00.000Z')).toBe('2026-12-22 10:00:00.000');
});

test('a connection stays the same object, whose session is set once, and a failure gives none', () => {
  const pool = uniform(poolOf([]));

  const [first, second] = [connectionOf(pool), connectionOf(pool)];

  expect([first === second, first?.threadId]).toEqual([true, 7]);
  expect(connectionOf(uniform(poolOf([], new Error('down'))))).toBeUndefined();
});
