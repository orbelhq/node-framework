import { AsyncLocalStorage } from 'node:async_hooks';

import { PostgresDialect, type PostgresPool, type RawBuilder, sql } from 'kysely';
import { type ClientBase, Pool, type PoolConfig, types } from 'pg';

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
  type Queries,
  Renewal,
  type RowId,
  upsertOnConflict,
} from '../database/index.ts';

// A date is no moment, and a time without a zone is in UTC: pg would read both in the time zone of the server.
const { DATE, TIMESTAMP, TIMESTAMPTZ } = types.builtins;
const textTypes: ReadonlySet<number> = new Set([DATE, TIMESTAMP, TIMESTAMPTZ]);

// restrict_violation, foreign_key_violation, unique_violation, exclusion_violation. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set(['23001', '23503', '23505', '23P01']);

// read_only_sql_transaction: the server became a replica, or the transaction itself was asked to only read.
const refusal = '25006';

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

/** The connections of a pool, but those that a renewal ends. The request that finds one waits in the queue again. */
function renewed(pool: Pool, renewal: Renewal): PostgresPool {
  pool.on('connect', renewal.opened.bind(renewal));

  const take = async (): ReturnType<PostgresPool['connect']> => {
    const client = await pool.connect();

    if (renewal.isOver(client)) {
      client.release(true);

      return take();
    }

    return client;
  };

  return { connect: take, end: pool.end.bind(pool), options: pool.options };
}

/** The connections of a pool, each one known to the loan of the transaction that takes it. */
function lending(pool: PostgresPool, loans: AsyncLocalStorage<Loan>): PostgresPool {
  const connectForLoan = async (): ReturnType<PostgresPool['connect']> => {
    const client = await pool.connect();

    loans.getStore()?.take(client);

    return client;
  };

  return { ...pool, connect: connectForLoan };
}

async function runScript(transaction: Queries, script: string): Promise<void> {
  await sql.raw(script).execute(transaction);
}

function limited(settings: PoolConfig, timeouts: DatabaseTimeouts): Pool {
  const pool = connect({
    ...settings,
    connectionTimeoutMillis: timeouts.acquire * 1000,
    statement_timeout: timeouts.query * 1000,
    idle_in_transaction_session_timeout: timeouts.query * 1000,
  });

  pool.on('connect', ({ connection }) => {
    cutWhenSilent(connection.stream, timeouts);
  });

  return pool;
}

function open(connectionString: string, max?: number, timeouts = databaseTimeouts): Connection {
  const renewal = new Renewal();
  const loans = new AsyncLocalStorage<Loan>();
  const pool = lending(renewed(limited({ connectionString, max }, timeouts), renewal), loans);

  return { dialect: new PostgresDialect({ pool }), renew: renewal.renew.bind(renewal), runScript, loans };
}

function onlyRead(client: ClientBase, done: (error?: Error) => void): void {
  client.query('SET default_transaction_read_only = on', done);
}

function openReplica(connectionString: string, max?: number, timeouts = databaseTimeouts): Connection {
  const pool = limited({ connectionString, max, verify: onlyRead }, timeouts);

  return { dialect: new PostgresDialect({ pool }), runScript };
}

// The statements that wait for the transactions before them, for as long as these last, and let the others read and
// write meanwhile. A limit would leave an index that is not valid. Any other file keeps it: one that is not recognised,
// as after a block comment, fails after 5 seconds and blocks nothing.
const index = /^(?:CREATE\s+(?:UNIQUE\s+)?INDEX|DROP\s+INDEX|REINDEX\s+\w+)\s+CONCURRENTLY\b/i;
// PostgreSQL ends a comment at either end of a line.
const comments = /^(?:\s*--[^\r\n]*\r?\n)*\s*/;

// Two queries: PostgreSQL makes one transaction of several statements. The limit is the one of the session, that each
// file sets again.
async function runAlone(queries: Queries, script: string): Promise<void> {
  const limit = index.test(script.replace(comments, '')) ? 0 : migrationLockTimeout;

  await sql.raw(`SET lock_timeout = '${String(limit)}s'`).execute(queries);
  await runScript(queries, script);
}

// A migration may last. But one that waits for a table makes every query on it wait behind: it gives up instead.
function openForScripts(url: string): Connection {
  return {
    dialect: new PostgresDialect({ pool: connect({ connectionString: url, max: 1 }) }),
    runScript: async (transaction, script) => {
      await sql.raw(`SET LOCAL lock_timeout = '${String(migrationLockTimeout)}s';\n${script}`).execute(transaction);
    },
    runAlone,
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
  isReadOnly: (error) => (error as { readonly code?: unknown }).code === refusal,
  access:
    "SELECT CASE current_setting('transaction_read_only') WHEN 'on' THEN 'read_only' ELSE 'read_write' END AS access",
  migrationLock: {
    take: "SELECT pg_try_advisory_lock(hashtext('orbel.migrations')) AS held",
    release: "SELECT pg_advisory_unlock(hashtext('orbel.migrations'))",
  },
  eraser: "SELECT format('DROP SCHEMA %1$I CASCADE; CREATE SCHEMA %1$I', current_schema()) AS script",
  keepsSchemaChanges: false,
  lock: (transaction, table, id) => lockForUpdate(transaction, table, toId(id)),
  upsert: upsertOnConflict,
  toId,
  toTime: (time) => time,
};
