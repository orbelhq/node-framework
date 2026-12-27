import type { MysqlPool, MysqlPoolConnection } from 'kysely';
import type { PoolConnection, TypeCastField, TypeCastNext } from 'mysql2';

import { instantOf } from '../database/index.ts';

type Read = (text: string) => unknown;

const isTrue: Read = (text) => text !== '0';
const parseJson: Read = (text) => JSON.parse(text);

const reads: ReadonlyMap<string, Read> = new Map([
  ['DATETIME', instantOf],
  ['TIMESTAMP', instantOf],
]);

// `BOOLEAN` is another name of `TINYINT(1)`, and MariaDB keeps JSON in a text that it names so.
function readOf({ type, length, extendedFormat }: TypeCastField): Read | undefined {
  if (extendedFormat === 'json') {
    return parseJson;
  }

  return type === 'TINY' && length === 1 ? isTrue : reads.get(type);
}

function typeCast(field: TypeCastField, next: TypeCastNext): unknown {
  const read = readOf(field);

  if (read === undefined) {
    return next();
  }

  const text = field.string('utf8');

  return text === null ? null : read(text);
}

/** The text of a time in UTC, from the one that JSON has: MySQL refuses its letters. */
export function toTime(time: string): string {
  return time.replace('T', ' ').replace('Z', '');
}

function toInput(value: unknown): unknown {
  return value instanceof Date ? toTime(value.toISOString()) : value;
}

type Done = Parameters<MysqlPoolConnection['query']>[2];

function uniformOf(connection: PoolConnection): MysqlPoolConnection {
  const query = (sql: string, parameters: readonly unknown[], done?: Done): unknown =>
    connection.query({ sql, values: parameters.map(toInput), typeCast }, done as never);

  return {
    config: connection.config,
    threadId: connection.threadId,
    query: query as MysqlPoolConnection['query'],
    connect: connection.connect.bind(connection),
    destroy: connection.destroy.bind(connection),
    release: connection.release.bind(connection),
  };
}

/**
 * The connections of a pool, whose queries read what those of the other databases do: a boolean, and a time as a text
 * in UTC. An ORM gets the connection itself, whose values it converts its own way.
 */
export function uniform(pool: MysqlPool): MysqlPool {
  // Kysely sets the session of an object that it does not know yet.
  const known = new WeakMap<object, MysqlPoolConnection>();
  const sameFor = (connection: MysqlPoolConnection): MysqlPoolConnection => {
    const same = known.get(connection) ?? uniformOf(connection as unknown as PoolConnection);

    known.set(connection, same);

    return same;
  };

  return {
    end: pool.end.bind(pool),
    getConnection: (give) => {
      pool.getConnection((error, connection: MysqlPoolConnection | undefined) => {
        give(error, connection === undefined ? (connection as never) : sameFor(connection));
      });
    },
  };
}
