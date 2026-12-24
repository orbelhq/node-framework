import { PostgresDialect, type RawBuilder, sql } from 'kysely';
import { Pool, types } from 'pg';

import {
  type Connection,
  type DatabaseDriver,
  lockForUpdate,
  outagesOf,
  type RowId,
  upsertOnConflict,
} from '../database/index.ts';

// A date is no moment, and a time without a zone is in UTC: pg would read both in the time zone of the server.
const { DATE, TIMESTAMP, TIMESTAMPTZ } = types.builtins;
const textTypes: ReadonlySet<number> = new Set([DATE, TIMESTAMP, TIMESTAMPTZ]);

// restrict_violation, foreign_key_violation, unique_violation, exclusion_violation. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set(['23001', '23503', '23505', '23P01']);

// serialization_failure, deadlock_detected, lock_not_available, too_many_connections, cannot_connect_now; then the
// server that stops.
const outages = outagesOf(['40001', '40P01', '55P03', '53300', '57P03'], ['57P01', '57P02']);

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

function open(url: string, maxConnections = 10): Connection {
  const pool = new Pool({ connectionString: url, max: maxConnections, types: { getTypeParser: parserOf } });

  pool.on('error', ignoreIdleConnection);

  return {
    dialect: new PostgresDialect({ pool }),
    runScript: async (transaction, script) => {
      await sql.raw(script).execute(transaction);
    },
  };
}

function toId(id: RowId): RawBuilder<RowId> {
  return typeof id === 'number' ? sql<number>`cast(${id} as bigint)` : sql.val(id);
}

/**
 * PostgreSQL, with the package `pg` that the project installs: `new App(config, [postgres])`, and
 * `DATABASE_URL=postgres://user:password@localhost:5432/shop`.
 */
export const postgres: DatabaseDriver = {
  name: 'postgres',
  schemes: ['postgres', 'postgresql'],
  columns: { id: 'BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY', time: 'TIMESTAMPTZ', longText: 'TEXT', quote: '"' },
  open,
  isConflict: (error) => conflicts.has((error as { readonly code?: unknown }).code),
  outageOf: (error) => outages.get((error as { readonly code?: unknown }).code),
  migrationLock: {
    take: "SELECT pg_advisory_lock(hashtext('orbel.migrations'))",
    release: "SELECT pg_advisory_unlock(hashtext('orbel.migrations'))",
  },
  eraser: "SELECT format('DROP SCHEMA %1$I CASCADE; CREATE SCHEMA %1$I', current_schema()) AS script",
  keepsSchemaChanges: false,
  lock: (transaction, table, id) => lockForUpdate(transaction, table, toId(id)),
  upsert: upsertOnConflict,
  toId,
  toTime: (time) => time,
};
