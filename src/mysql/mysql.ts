import { CompiledQuery, MysqlDialect, type MysqlPool, sql } from 'kysely';
import { createPool, type Pool, type PoolConnection, type PoolOptions } from 'mysql2';

import { type DatabaseTimeouts, databaseTimeouts } from '../config/index.ts';
import {
  type Connection,
  cutWhenSilent,
  type DatabaseDriver,
  lockForUpdate,
  migrationLockTimeout,
  type Outage,
  outagesOf,
} from '../database/index.ts';

// A duplicate entry, then the two sides of a foreign key. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set([1062, 1451, 1452]);

const noConnection = 'NO_CONNECTION_IN_TIME';

// No connection in time, too many of them, a wait for a lock that lasts, a deadlock; then a connection that breaks or a
// server that stops.
const outages = outagesOf(
  [noConnection, 'ER_CON_COUNT_ERROR', 'ER_LOCK_WAIT_TIMEOUT', 'ER_LOCK_DEADLOCK', 'ER_QUERY_TIMEOUT'],
  ['PROTOCOL_CONNECTION_LOST', 'ER_SERVER_SHUTDOWN'],
);

// What mysql2 gives no code to: the query that took too long on MariaDB.
const slowQuery = 1969;

interface Failure {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly fatal?: boolean;
}

// So has the query on a connection that broke before it, whose error is fatal.
function outageWithoutCode({ errno, fatal }: Failure): Outage | undefined {
  if (errno === slowQuery) {
    return 'busy';
  }

  return fatal === true ? 'lost' : undefined;
}

function outageOf(error: unknown): Outage | undefined {
  const failure = error as Failure;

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

/** The connections of a pool, given in time: mysql2 waits for one without end. */
function inTime(pool: Pool, timeouts: DatabaseTimeouts): MysqlPool {
  return {
    end: pool.end.bind(pool),
    getConnection: (give) => {
      const waiting = new Waiting(give, timeouts);

      pool.getConnection(waiting.end.bind(waiting));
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

// One statement at a time: a query built from a client by mistake never runs a second one.
function poolOf(uri: string, connectionLimit = 10, timeouts = databaseTimeouts): MysqlPool {
  const pool = createPool({ ...plain, uri, connectionLimit, connectTimeout: timeouts.acquire * 1000 });

  pool.on('connection', (connection) => {
    cutWhenSilent(Reflect.get(connection, 'stream'), timeouts);
  });

  return inTime(pool, timeouts);
}

function open(uri: string, maxConnections?: number, timeouts = databaseTimeouts): Connection {
  return connect(poolOf(uri, maxConnections, timeouts), sessionOf(timeouts));
}

function openReplica(uri: string, maxConnections?: number, timeouts = databaseTimeouts): Connection {
  return connect(poolOf(uri, maxConnections, timeouts), sessionOf(timeouts), 'SET SESSION TRANSACTION READ ONLY');
}

function openForScripts(uri: string): Connection {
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
  // The lock is of the whole server: its name holds the one of the database. It waits for a year at most, as MariaDB
  // refuses the -1 of MySQL, which waits without end.
  migrationLock: {
    take: "SELECT GET_LOCK(LEFT(CONCAT('orbel.', DATABASE()), 64), 31536000)",
    release: "SELECT RELEASE_LOCK(LEFT(CONCAT('orbel.', DATABASE()), 64))",
  },
  eraser: "SELECT REPLACE('DROP DATABASE `?`; CREATE DATABASE `?`', '?', REPLACE(DATABASE(), '`', '``')) AS script",
  keepsSchemaChanges: true,
  lock: (transaction, table, id) => lockForUpdate(transaction, table, sql.val(id)),
  // MySQL has no DO NOTHING: the id that stays the same changes nothing.
  upsert: (insertion, update) => insertion.onDuplicateKeyUpdate({ id: sql.ref('id'), ...update }),
  toId: (id) => sql.val(id),
  toTime: (time) => time.replace('T', ' ').replace('Z', ''),
};
