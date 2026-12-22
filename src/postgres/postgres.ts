import { PostgresDialect, sql } from 'kysely';
import { Pool, types } from 'pg';

import type { Connection, DatabaseDriver } from '../database/index.ts';

// A date is no moment, and a time without a zone is in UTC: pg would read both in the time zone of the server.
const { DATE, TIMESTAMP, TIMESTAMPTZ } = types.builtins;
const textTypes: ReadonlySet<number> = new Set([DATE, TIMESTAMP, TIMESTAMPTZ]);

function asText(value: string): string {
  return value;
}

function parserOf(type: Parameters<typeof types.getTypeParser>[0], format?: 'text' | 'binary'): unknown {
  return textTypes.has(type) ? asText : types.getTypeParser(type, format);
}

// The pool replaces an idle connection that the server cut. Without a listener, that error would stop the process.
function ignoreIdleConnection(): void {
  return undefined;
}

function open(url: string): Connection {
  const pool = new Pool({ connectionString: url, types: { getTypeParser: parserOf } });

  pool.on('error', ignoreIdleConnection);

  return {
    dialect: new PostgresDialect({ pool }),
    runScript: async (transaction, script) => {
      await sql.raw(script).execute(transaction);
    },
  };
}

/**
 * PostgreSQL, with the package `pg` that the project installs: `new App(config, [postgres])`, and
 * `DATABASE_URL=postgres://user:password@localhost:5432/shop`.
 */
export const postgres: DatabaseDriver = {
  name: 'postgres',
  schemes: ['postgres', 'postgresql'],
  open,
  // The class 23 of the codes of SQL: a constraint.
  isConflict: (error) => String((error as { readonly code?: unknown }).code).startsWith('23'),
  keepsSchemaChanges: false,
  toId: (id) => sql<number>`cast(${id} as bigint)`,
  toTime: (time) => time,
};
