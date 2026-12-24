import { CompiledQuery, MysqlDialect, sql } from 'kysely';
import { createPool, type PoolOptions } from 'mysql2';

import { type Connection, type DatabaseDriver, lockForUpdate, outagesOf } from '../database/index.ts';

// A duplicate entry, then the two sides of a foreign key. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set([1062, 1451, 1452]);

// Too many connections, a wait for a lock that lasts, a deadlock; then a connection that breaks or a server that stops.
const outages = outagesOf(
  ['ER_CON_COUNT_ERROR', 'ER_LOCK_WAIT_TIMEOUT', 'ER_LOCK_DEADLOCK'],
  ['PROTOCOL_CONNECTION_LOST', 'ER_SERVER_SHUTDOWN'],
);

type PoolSettings = Pick<PoolOptions, 'connectionLimit' | 'multipleStatements'>;

function connect(uri: string, settings: PoolSettings): Connection {
  // A date is no moment, and a time without a zone is in UTC: both stay as they are written.
  const pool = createPool({ uri, ...settings, dateStrings: true, supportBigNumbers: true });

  return {
    dialect: new MysqlDialect({
      pool,
      onCreateConnection: async (connection) => {
        await connection.executeQuery(CompiledQuery.raw("SET time_zone = '+00:00'"));
      },
    }),
    runScript: async (transaction, script) => {
      await sql.raw(script).execute(transaction);
    },
  };
}

/**
 * MySQL, with the package `mysql2` that the project installs: `new App(config, [mysql])`, and
 * `DATABASE_URL=mysql://user:password@localhost:3306/shop`.
 */
export const mysql: DatabaseDriver = {
  name: 'mysql',
  schemes: ['mysql'],
  columns: { id: 'BIGINT AUTO_INCREMENT PRIMARY KEY', time: 'DATETIME(3)', longText: 'MEDIUMTEXT', quote: '`' },
  // One statement at a time: a query built from a client by mistake never runs a second one.
  open: (url, maxConnections = 10) => connect(url, { connectionLimit: maxConnections }),
  openForScripts: (url) => connect(url, { multipleStatements: true }),
  isConflict: (error) => conflicts.has((error as { readonly errno?: unknown }).errno),
  outageOf: (error) => outages.get((error as { readonly code?: unknown }).code),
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
