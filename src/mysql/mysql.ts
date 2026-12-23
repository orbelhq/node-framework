import { CompiledQuery, MysqlDialect, sql } from 'kysely';
import { createPool } from 'mysql2';

import { type Connection, type DatabaseDriver, lockForUpdate } from '../database/index.ts';

// A duplicate entry, then the two sides of a foreign key. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set([1062, 1451, 1452]);

function connect(uri: string, multipleStatements: boolean): Connection {
  // A date is no moment, and a time without a zone is in UTC: both stay as they are written.
  const pool = createPool({ uri, multipleStatements, dateStrings: true, supportBigNumbers: true });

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
  columns: { id: 'BIGINT AUTO_INCREMENT PRIMARY KEY', time: 'DATETIME(3)', quote: '`' },
  // One statement at a time: a query built from a client by mistake never runs a second one.
  open: (url) => connect(url, false),
  openForScripts: (url) => connect(url, true),
  isConflict: (error) => conflicts.has((error as { readonly errno?: unknown }).errno),
  // The lock is of the whole server: its name holds the one of the database.
  migrationLock: {
    take: "SELECT GET_LOCK(LEFT(CONCAT('orbel.', DATABASE()), 64), -1)",
    release: "SELECT RELEASE_LOCK(LEFT(CONCAT('orbel.', DATABASE()), 64))",
  },
  keepsSchemaChanges: true,
  lock: (transaction, table, id) => lockForUpdate(transaction, table, sql.val(id)),
  toId: (id) => sql.val(id),
  toTime: (time) => time.replace('T', ' ').replace('Z', ''),
};
