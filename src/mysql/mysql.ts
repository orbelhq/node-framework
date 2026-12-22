import { CompiledQuery, MysqlDialect, sql } from 'kysely';
import { createPool } from 'mysql2';

import type { Connection, DatabaseDriver } from '../database/index.ts';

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
  // One statement at a time: a query built from a client by mistake never runs a second one.
  open: (url) => connect(url, false),
  openForScripts: (url) => connect(url, true),
  // The class 23 of the states of SQL: a constraint.
  isConflict: (error) => String((error as { readonly sqlState?: unknown }).sqlState).startsWith('23'),
  keepsSchemaChanges: true,
  toId: (id) => sql.val(id),
  toTime: (time) => time.replace('T', ' ').replace('Z', ''),
};
