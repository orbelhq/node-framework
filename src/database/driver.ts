import { Socket } from 'node:net';

import {
  type DatabaseConnection,
  type Dialect,
  type Driver,
  type InsertQueryBuilder,
  type InsertResult,
  type Kysely,
  type RawBuilder,
  type SelectQueryBuilder,
} from 'kysely';

import type { DatabaseTimeouts } from '../config/index.ts';
import type { Lender } from './loan.ts';

/** The id of a row: the number that its table gives, or the text that its domain does, such as a UUID. */
export type RowId = number | string;

/** The queries of a database, by Kysely: `queries.$extendTables<{ users: User }>()` types them. */
export type Queries = Kysely<Record<string, Record<string, unknown>>>;

/** The insertion of a row, by its `id`. */
export type Insertion = InsertQueryBuilder<Record<string, Record<string, unknown>>, string, InsertResult>;

/** The selection of whole rows of a table. */
export type RowSelection = SelectQueryBuilder<Record<string, Record<string, unknown>>, string, Record<string, unknown>>;

/** A database that a driver opened. Nothing connects before the first query. */
export interface Connection extends Lender {
  readonly dialect: Dialect;
  /** Runs every statement of a migration inside its transaction. */
  readonly runScript: (transaction: Queries, script: string) => Promise<void>;
  /** Runs a migration that refuses a transaction, when the statement alone would wait for a table without end. */
  readonly runAlone?: Connection['runScript'];
  /** Replaces the open connections, each one once its request is over: the server that they lead to only reads. */
  readonly renew?: () => void;
}

/** Whether a server takes writes: one that became a replica only reads. */
export type Access = 'read_write' | 'read_only';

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

// While no server writes, each refusal would replace the connections of every other request.
const renewalInterval = 1000;

/**
 * Knows the connections of a pool to replace. A server that becomes a replica, when another one takes over, may keep
 * its connections: they would refuse each write, and read what is out of date, for as long as they live. After `renew`,
 * those opened before are over, at most every second.
 */
export class Renewal {
  readonly #opened = new WeakMap<object, number>();
  #since = -Infinity;

  opened(connection: object): void {
    this.#opened.set(connection, performance.now());
  }

  renew(): void {
    const now = performance.now();

    if (now - this.#since >= renewalInterval) {
      this.#since = now;
    }
  }

  isOver(connection: object): boolean {
    return Number(this.#opened.get(connection)) < this.#since;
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
   * The statements that keep the migrations to one process at a time. `take` is asked again until its row says, as
   * `held`, 1 or true. One without `held` waits itself, which `-- orbel:no-transaction` does not allow. SQLite needs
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
  /** Whether a write may have been refused by a server that only reads: `access` then confirms it. */
  readonly isReadOnly?: (error: unknown) => boolean;
  /** The query whose only row holds the `Access` of the server, as `access`: `/ready` shows it. */
  readonly access?: string;
  /** Holds a row in a transaction, first of all: no other write changes it until the transaction ends. */
  readonly lock: (transaction: Queries, table: string, id: RowId) => Promise<void>;
  /**
   * Makes a selection read the row that `lock` holds as it is stored, on a database whose transactions go on reading
   * the state of their first query.
   */
  readonly readLatest?: (selection: RowSelection) => RowSelection;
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

type Execute = DatabaseConnection['executeQuery'];

/** What listens to the errors of the connections of a dialect. It never throws. */
export interface Listener {
  /** Hears each error, that of a connection which cannot be opened included. */
  readonly hear: (error: unknown) => void;
  /** Hears the errors again once their connection can answer `execute`. */
  readonly confirm?: (errors: readonly unknown[], execute: Execute) => Promise<void>;
}

/**
 * Has each error of a connection confirmed on that connection, before the request hears of it. Those of a transaction
 * wait for its end, as PostgreSQL answers nothing more until then. The connection stays the one that its driver made.
 */
class Confirmation {
  readonly #listener: Listener;
  readonly #execute: Execute;
  #waiting: unknown[] | undefined;

  constructor(connection: DatabaseConnection, listener: Listener) {
    const execute: Execute = connection.executeQuery.bind(connection);

    this.#listener = listener;
    this.#execute = execute;
    connection.executeQuery = (query, options) => execute<never>(query, options).catch(this.#hear.bind(this));
  }

  begin(): void {
    this.#waiting = [];
  }

  /** Forgets the errors that a transaction got over. */
  succeed(): void {
    this.#waiting = undefined;
  }

  /** Confirms the errors of a transaction that wrote nothing. */
  async end(): Promise<void> {
    const errors = this.#waiting ?? [];

    this.#waiting = undefined;
    await this.#listener.confirm?.(errors, this.#execute);
  }

  async #hear(error: unknown): Promise<never> {
    this.#listener.hear(error);

    if (this.#waiting === undefined) {
      await this.#listener.confirm?.([error], this.#execute);
    } else {
      this.#waiting.push(error);
    }

    throw error;
  }
}

type Find = (connection: DatabaseConnection) => Confirmation;

function confirmTransactions(driver: Driver, find: Find): void {
  const begin = driver.beginTransaction.bind(driver);
  const commit = driver.commitTransaction.bind(driver);
  const rollback = driver.rollbackTransaction.bind(driver);

  driver.beginTransaction = async (connection, settings) => {
    await begin(connection, settings);
    find(connection).begin();
  };
  driver.commitTransaction = async (connection) => {
    await commit(connection);
    find(connection).succeed();
  };
  driver.rollbackTransaction = (connection) => rollback(connection).finally(() => find(connection).end());
}

function finderOf(listener: Listener): Find {
  const confirmations = new WeakMap<DatabaseConnection, Confirmation>();

  return (connection) => {
    const confirmation = confirmations.get(connection) ?? new Confirmation(connection, listener);

    confirmations.set(connection, confirmation);

    return confirmation;
  };
}

function confirmedDriver(driver: Driver, listener: Listener): Driver {
  const acquire = driver.acquireConnection.bind(driver);
  const find = finderOf(listener);

  driver.acquireConnection = async (options) => {
    const connection = await acquire(options).catch((error: unknown) => {
      listener.hear(error);

      throw error;
    });

    find(connection);

    return connection;
  };
  confirmTransactions(driver, find);

  return driver;
}

/** A dialect whose errors are confirmed on the connection that gave them, in a transaction or not. */
export function confirmedDialect(dialect: Dialect, listener: Listener): Dialect {
  return {
    createDriver: () => confirmedDriver(dialect.createDriver(), listener),
    createAdapter: dialect.createAdapter.bind(dialect),
    createQueryCompiler: dialect.createQueryCompiler.bind(dialect),
    createIntrospector: dialect.createIntrospector.bind(dialect),
  };
}
