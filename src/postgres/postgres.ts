import { PostgresDialect, type RawBuilder, sql } from 'kysely';
import { type ClientBase, Pool, type PoolConfig, types } from 'pg';

import { type DatabaseTimeouts, databaseTimeouts } from '../config/index.ts';
import {
  type Connection,
  cutWhenSilent,
  type DatabaseDriver,
  lockForUpdate,
  migrationLockTimeout,
  type Outage,
  outagesOf,
  type RowId,
  upsertOnConflict,
} from '../database/index.ts';

// A date is no moment, and a time without a zone is in UTC: pg would read both in the time zone of the server.
const { DATE, TIMESTAMP, TIMESTAMPTZ } = types.builtins;
const textTypes: ReadonlySet<number> = new Set([DATE, TIMESTAMP, TIMESTAMPTZ]);

// restrict_violation, foreign_key_violation, unique_violation, exclusion_violation. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set(['23001', '23503', '23505', '23P01']);

// serialization_failure, deadlock_detected, lock_not_available, too_many_connections, cannot_connect_now and the query
// that took too long; then the server that stops, and the transaction that waited too long for its next query.
const outages = outagesOf(['40001', '40P01', '55P03', '53300', '57P03', '57014'], ['57P01', '57P02', '25P03']);

// What `pg` says without a code: no connection in time, then one that broke.
const unspoken: readonly (readonly [Outage, RegExp])[] = [
  ['busy', /^(timeout exceeded when trying to connect|Connection terminated due to connection timeout)/],
  ['lost', /^(Connection terminated|Client has encountered a connection error)/],
];

function outageOf(error: unknown): Outage | undefined {
  const { code, message = '' } = error as { readonly code?: unknown; readonly message?: string };

  return code === undefined ? unspoken.find(([, shape]) => shape.test(message))?.[0] : outages.get(code);
}

function asText(value: string): string {
  return value;
}

function parserOf(type: Parameters<typeof types.getTypeParser>[0], format?: 'text' | 'binary'): unknown {
  return textTypes.has(type) ? asText : types.getTypeParser(type, format);
}

// The query that runs has the error too, and so does the next one. Without a listener, a connection that the server
// cuts, idle or between two queries of a transaction, would stop the process. The pool replaces it.
function ignoreCut(): void {
  return undefined;
}

function connect(settings: PoolConfig): Pool {
  const pool = new Pool({ ...settings, keepAlive: true, types: { getTypeParser: parserOf } });

  pool.on('error', ignoreCut);
  pool.on('connect', (client) => client.on('error', ignoreCut));

  return pool;
}

function limited(settings: PoolConfig, timeouts: DatabaseTimeouts): Connection {
  const pool = connect({
    ...settings,
    connectionTimeoutMillis: timeouts.acquire * 1000,
    statement_timeout: timeouts.query * 1000,
    idle_in_transaction_session_timeout: timeouts.query * 1000,
  });

  pool.on('connect', ({ connection }) => {
    cutWhenSilent(connection.stream, timeouts);
  });

  return {
    dialect: new PostgresDialect({ pool }),
    runScript: async (transaction, script) => {
      await sql.raw(script).execute(transaction);
    },
  };
}

function open(connectionString: string, max?: number, timeouts = databaseTimeouts): Connection {
  return limited({ connectionString, max }, timeouts);
}

function onlyRead(client: ClientBase, done: (error?: Error) => void): void {
  client.query('SET default_transaction_read_only = on', done);
}

function openReplica(connectionString: string, max?: number, timeouts = databaseTimeouts): Connection {
  return limited({ connectionString, max, verify: onlyRead }, timeouts);
}

// A migration may last. But one that waits for a table makes every query on it wait behind: it gives up instead.
function openForScripts(url: string): Connection {
  return {
    dialect: new PostgresDialect({ pool: connect({ connectionString: url, max: 1 }) }),
    runScript: async (transaction, script) => {
      await sql.raw(`SET LOCAL lock_timeout = '${String(migrationLockTimeout)}s';\n${script}`).execute(transaction);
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
  openReplica,
  openForScripts,
  isConflict: (error) => conflicts.has((error as { readonly code?: unknown }).code),
  outageOf,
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
