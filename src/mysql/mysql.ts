import { AsyncLocalStorage } from 'node:async_hooks';

import { CompiledQuery, MysqlDialect, type MysqlPool, sql } from 'kysely';
import { createPool, type Pool, type PoolConnection, type PoolOptions } from 'mysql2';

import { type DatabaseTimeouts, databaseTimeouts } from '../config/index.ts';
import {
  type Connection,
  cutWhenSilent,
  type DatabaseDriver,
  type Loan,
  lockForUpdate,
  migrationLockTimeout,
  type Outage,
  outagesOf,
  Renewal,
} from '../database/index.ts';
import { toTime, uniform } from './values.ts';

// A duplicate entry, then the two sides of a foreign key. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set([1062, 1451, 1452]);

const noConnection = 'NO_CONNECTION_IN_TIME';

// No connection in time, too many of them, a wait for a lock that lasts, a deadlock, and for MariaDB a row that changed
// since the transaction began to read; then a connection that breaks or a server that stops.
const outages = outagesOf(
  [noConnection, 'ER_CON_COUNT_ERROR', 'ER_LOCK_WAIT_TIMEOUT', 'ER_LOCK_DEADLOCK', 'ER_CHECKREAD', 'ER_QUERY_TIMEOUT'],
  ['PROTOCOL_CONNECTION_LOST', 'ER_SERVER_SHUTDOWN'],
);

// What mysql2 gives no code to: the query that took too long on MariaDB.
const slowQuery = 1969;

interface Failure {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly fatal?: boolean;
  readonly message?: string;
}

// An option of the server prevents the statement, `--read-only` or another one; or InnoDB only reads.
const refusals: ReadonlySet<unknown> = new Set(['ER_OPTION_PREVENTS_STATEMENT', 'ER_READ_ONLY_MODE']);

// What it says of a query on a connection that closed before it. The connection with promises, that an ORM uses, may
// leave out that the error is fatal.
const closed = "Can't add new command when connection is in closed state";

// A deadlock ends the whole transaction, and the savepoints of an ORM with it: going back to one fails in its turn, and
// that error is the one that the ORM gives.
function hasNoSavepoint({ code, message = '' }: Failure): boolean {
  return code === 'ER_SP_DOES_NOT_EXIST' && message.startsWith('SAVEPOINT');
}

// So has the query on a connection that broke before it, whose error is fatal.
function outageWithoutCode({ errno, fatal, message = '' }: Failure): Outage | undefined {
  if (errno === slowQuery) {
    return 'busy';
  }

  return fatal === true || message.startsWith(closed) ? 'lost' : undefined;
}

function outageOf(error: unknown): Outage | undefined {
  const failure = error as Failure;

  if (hasNoSavepoint(failure)) {
    return 'busy';
  }

  return failure.code === undefined ? outageWithoutCode(failure) : outages.get(failure.code);
}

type Give = Parameters<MysqlPool['getConnection']>[0];

/** A request that waits for a connection, until the pool gives one or the time is over. */
class Waiting {
  readonly #late: NodeJS.Timeout;
  #give: Give | undefined;

  constructor(give: Give, { acquire }: DatabaseTimeouts) {
    this.#give = give;
    this.#late = setTimeout(this.#refuse.bind(this), acquire * 1000);
  }

  end(error: unknown, connection: PoolConnection | undefined): void {
    clearTimeout(this.#late);

    if (this.#give === undefined) {
      connection?.release();
    } else {
      this.#give(error, connection as Parameters<Give>[1]);
    }
  }

  #refuse(): void {
    const give = this.#give;

    this.#give = undefined;
    give?.(
      Object.assign(new Error('No connection to the database was free in time.'), { code: noConnection }),
      undefined as unknown as Parameters<Give>[1],
    );
  }
}

// Gives a request that waits a connection that no renewal ended.
function take(pool: Pool, waiting: Waiting, renewal?: Renewal): void {
  pool.getConnection((error, connection: PoolConnection | undefined) => {
    if (connection === undefined || renewal?.isOver(connection) !== true) {
      waiting.end(error, connection);

      return;
    }

    connection.destroy();
    take(pool, waiting, renewal);
  });
}

/** The connections of a pool, given in time: mysql2 waits for one without end. */
function inTime(pool: Pool, timeouts: DatabaseTimeouts, renewal?: Renewal): MysqlPool {
  return {
    end: pool.end.bind(pool),
    getConnection: (give) => {
      take(pool, new Waiting(give, timeouts), renewal);
    },
  };
}

/** The connections of a pool, each one known to the loan of the transaction that takes it. */
function lending(pool: MysqlPool, loans: AsyncLocalStorage<Loan>): MysqlPool {
  return {
    end: pool.end.bind(pool),
    getConnection: (give) => {
      // The pool answers out of the context of who asks.
      const loan = loans.getStore();

      pool.getConnection((error, connection) => {
        loan?.take(connection);
        give(error, connection);
      });
    },
  };
}

// MySQL and MariaDB name the time of a query their own way: each one skips the comment of the other.
function sessionOf({ query }: DatabaseTimeouts): string {
  const seconds = String(query);

  return (
    `SET time_zone = '+00:00', lock_wait_timeout = ${seconds}, innodb_lock_wait_timeout = ${seconds}` +
    ` /*!50708 , max_execution_time = ${seconds}000 */ /*M!100100 , max_statement_time = ${seconds} */`
  );
}

// A migration may last. But one that waits for a table makes every query on it wait behind: it gives up instead.
const migrationSession =
  `SET time_zone = '+00:00', lock_wait_timeout = ${String(migrationLockTimeout)}, ` +
  `innodb_lock_wait_timeout = ${String(migrationLockTimeout)}`;

function connect(pool: MysqlPool, ...session: readonly string[]): Connection {
  return {
    dialect: new MysqlDialect({
      pool,
      onCreateConnection: async (connection) => {
        for (const statement of session) {
          await connection.executeQuery(CompiledQuery.raw(statement));
        }
      },
    }),
    runScript: async (transaction, script) => {
      await sql.raw(script).execute(transaction);
    },
  };
}

// A date is no moment, and a time without a zone is in UTC: both stay as they are written.
const plain: PoolOptions = { dateStrings: true, supportBigNumbers: true };

// The error of `new URL` holds the whole URL, with its password, that the log would keep.
function checkUrl(uri: string): void {
  if (!URL.canParse(uri)) {
    throw new TypeError('DATABASE_URL is not a URL: percent-encode the special characters of its password.');
  }
}

// One statement at a time: a query built from a client by mistake never runs a second one.
function limited(settings: PoolOptions, timeouts: DatabaseTimeouts): Pool {
  const pool = createPool({ ...plain, ...settings, connectTimeout: timeouts.acquire * 1000 });

  pool.on('connection', (connection) => {
    cutWhenSilent(Reflect.get(connection, 'stream'), timeouts);
  });

  return pool;
}

function open(uri: string, connectionLimit = 10, timeouts = databaseTimeouts): Connection {
  checkUrl(uri);

  const pool = limited({ uri, connectionLimit }, timeouts);
  const renewal = new Renewal();
  const loans = new AsyncLocalStorage<Loan>();

  pool.on('connection', renewal.opened.bind(renewal));

  return {
    ...connect(uniform(lending(inTime(pool, timeouts, renewal), loans)), sessionOf(timeouts)),
    renew: renewal.renew.bind(renewal),
    loans,
  };
}

function openReplica(uri: string, connectionLimit = 10, timeouts = databaseTimeouts): Connection {
  const pool = inTime(limited({ uri, connectionLimit }, timeouts), timeouts);

  return connect(uniform(pool), sessionOf(timeouts), 'SET SESSION TRANSACTION READ ONLY');
}

function openForScripts(uri: string): Connection {
  checkUrl(uri);

  return connect(createPool({ ...plain, uri, multipleStatements: true }), migrationSession);
}

/**
 * MySQL, with the package `mysql2` that the project installs: `new App(config, [mysql])`, and
 * `DATABASE_URL=mysql://user:password@localhost:3306/shop`.
 */
export const mysql: DatabaseDriver = {
  name: 'mysql',
  schemes: ['mysql'],
  columns: { id: 'BIGINT AUTO_INCREMENT PRIMARY KEY', time: 'DATETIME(3)', longText: 'MEDIUMTEXT', quote: '`' },
  open,
  openReplica,
  openForScripts,
  isConflict: (error) => conflicts.has((error as { readonly errno?: unknown }).errno),
  outageOf,
  isReadOnly: (error) => refusals.has((error as Failure).code),
  // MariaDB says OFF for the 0 of MySQL. A server of InnoDB may only read without the first option.
  access: `SELECT IF(CONCAT(@@global.read_only) IN ('0', 'OFF') AND NOT @@global.innodb_read_only,
    'read_write', 'read_only') AS access`,
  // The lock is of the whole server: its name holds the one of the database.
  migrationLock: {
    take: "SELECT GET_LOCK(LEFT(CONCAT('orbel.', DATABASE()), 64), 0) AS held",
    release: "SELECT RELEASE_LOCK(LEFT(CONCAT('orbel.', DATABASE()), 64))",
  },
  eraser: "SELECT REPLACE('DROP DATABASE `?`; CREATE DATABASE `?`', '?', REPLACE(DATABASE(), '`', '``')) AS script",
  keepsSchemaChanges: true,
  lock: (transaction, table, id) => lockForUpdate(transaction, table, sql.val(id)),
  // A transaction reads the state of its first query, but for the rows that it reads to hold them.
  readLatest: (selection) => selection.forUpdate(),
  // MySQL has no DO NOTHING: the id that stays the same changes nothing.
  upsert: (insertion, update) => insertion.onDuplicateKeyUpdate({ id: sql.ref('id'), ...update }),
  toId: (id) => sql.val(id),
  toTime,
};
