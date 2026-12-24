import { Socket } from 'node:net';

import type { Dialect, InsertQueryBuilder, InsertResult, Kysely, RawBuilder } from 'kysely';

import type { DatabaseTimeouts } from '../config/index.ts';

/** The id of a row: the number that its table gives, or the text that its domain does, such as a UUID. */
export type RowId = number | string;

/** The queries of a database, by Kysely: `queries.$extendTables<{ users: User }>()` types them. */
export type Queries = Kysely<Record<string, Record<string, unknown>>>;

/** The insertion of a row, by its `id`. */
export type Insertion = InsertQueryBuilder<Record<string, Record<string, unknown>>, string, InsertResult>;

/** A database that a driver opened. Nothing connects before the first query. */
export interface Connection {
  readonly dialect: Dialect;
  /** Runs every statement of a migration inside its transaction. */
  readonly runScript: (transaction: Queries, script: string) => Promise<void>;
}

/** Why a database could not answer: it is `busy` or down, or its connection was `lost` before the answer. */
export type Outage = 'busy' | 'lost';

// No connection was made: nothing changed.
const unreachable = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'];

/** Sorts the codes of the errors of a driver by their outage. */
export function outagesOf(busy: readonly unknown[], lost: readonly unknown[]): ReadonlyMap<unknown, Outage> {
  return new Map([
    ...[...unreachable, ...busy].map((code) => [code, 'busy'] as const),
    ...['ECONNRESET', 'EPIPE', 'ETIMEDOUT', ...lost].map((code) => [code, 'lost'] as const),
  ]);
}

/** How long a migration waits for a table that others use, in seconds, before it fails. */
export const migrationLockTimeout = 5;

// The server stops a query by itself first, and keeps its connection. What stays silent for longer is frozen, or is a
// connection that nothing uses, which the pool replaces, or a write on MySQL, which has no limit of its own.
const grace = 2;

/**
 * Cuts the connection of a stream that stays silent for longer than a query may take, so that the request does not wait
 * for a frozen server or network. The socket has one timer, that costs nothing to a query.
 */
export function cutWhenSilent(stream: unknown, { query }: DatabaseTimeouts): void {
  if (stream instanceof Socket) {
    stream.setTimeout((query + grace) * 1000, () => {
      stream.destroy(Object.assign(new Error('The database does not answer any more.'), { code: 'ETIMEDOUT' }));
    });
  }
}

/** What differs from a database to another. SQLite is included; the project gives the others that it uses. */
export interface DatabaseDriver {
  /** The name that `orbel about` shows. */
  readonly name: string;
  /** How a `DATABASE_URL` of this database starts: `postgres`, before the first colon. */
  readonly schemes: readonly string[];
  /**
   * The types of columns that each database names its own way, `longText` for a text beyond 64 KB, and its quote of a
   * name, to write a migration.
   */
  readonly columns: {
    readonly id: string;
    readonly time: string;
    readonly longText: string;
    readonly quote: string;
  };
  readonly open: (url: string, maxConnections?: number, timeouts?: DatabaseTimeouts) => Connection;
  /**
   * Opens a replica, as `open` does, with connections on which the server refuses to write. A database without this
   * takes no `DATABASE_READ_URL`.
   */
  readonly openReplica?: DatabaseDriver['open'];
  /**
   * Opens the connections of the migrations, when they differ from those of `open`: they run several statements at
   * once, for as long as it takes, but do not wait long for a table that others use.
   */
  readonly openForScripts?: (url: string) => Connection;
  /**
   * The statements that keep the migrations to one process at a time, on a database that has such a lock. SQLite needs
   * none: its first write gives a transaction the whole file.
   */
  readonly migrationLock?: { readonly take: string; readonly release: string };
  /**
   * The query whose only row holds, as `script`, the statements that drop all that the open database holds.
   * `orbel db reset` and the tests on a server need it.
   */
  readonly eraser?: string;
  /** Whether each CREATE, ALTER or DROP stays when its transaction fails. */
  readonly keepsSchemaChanges: boolean;
  /** Whether a constraint refused a write: a value that must be unique, or a foreign key. */
  readonly isConflict: (error: unknown) => boolean;
  /**
   * Why the database could not answer a query, if it is not the query itself: `busy` when nothing changed, and `lost`
   * when the connection broke, so that a write may be made or not.
   */
  readonly outageOf: (error: unknown) => Outage | undefined;
  /** Holds a row in a transaction, first of all: no other write changes it until the transaction ends. */
  readonly lock: (transaction: Queries, table: string, id: RowId) => Promise<void>;
  /**
   * Makes an insertion change these columns of the row that already has its id, or leave that row alone when there is
   * none to change. `ON CONFLICT (id)` of SQLite and PostgreSQL by default.
   */
  readonly upsert?: (insertion: Insertion, update: Readonly<Record<string, unknown>>) => Insertion;
  /** An id in a query. One too large for the column finds nothing. */
  readonly toId: (id: RowId) => RawBuilder<RowId>;
  /** A time in a query, from its text in UTC: `2026-12-22T10:00:00.000Z`. */
  readonly toTime: (time: string) => string;
}

/** Holds a row until the transaction ends, on a database that has `SELECT ... FOR UPDATE`. */
export async function lockForUpdate(transaction: Queries, table: string, id: RawBuilder<RowId>): Promise<void> {
  await transaction.selectFrom(table).select('id').where('id', '=', id).forUpdate().execute();
}

/** The `upsert` of a database that has `INSERT ... ON CONFLICT`. */
export function upsertOnConflict(insertion: Insertion, update: Readonly<Record<string, unknown>>): Insertion {
  return insertion.onConflict((conflict) => {
    const taken = conflict.column('id');

    return Object.keys(update).length === 0 ? taken.doNothing() : taken.doUpdateSet(update);
  });
}
