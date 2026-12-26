import { sql } from 'kysely';

import type { DatabaseDriver, Queries } from '../database/index.ts';

/** The types of the columns of the jobs. */
export interface JobColumns {
  readonly id: string;
  /** A short text, of so many characters. */
  readonly text: (length: number) => string;
  readonly key: string;
  readonly priority: string;
  /** A time or a duration, in milliseconds. */
  readonly moment: string;
}

/** What each database writes its own way for the jobs. */
export interface JobsDialect {
  /** The time of the database, in milliseconds since 1970: the clocks of the servers differ. */
  readonly now: string;
  /** Ends an insertion: the row that has the key already is held, and does not change. */
  readonly keepRow: string;
  /** Ends an insertion: the schedule that has the name already does not change. */
  readonly keepSchedule: string;
  /** Whether a selection may hold its rows. SQLite has no `SELECT ... FOR UPDATE`. */
  readonly holdsRows: boolean;
  /** The codes of an error that undid a whole transaction, for another one to go on: it may run again at once. */
  readonly deadlocks: readonly unknown[];
  readonly columns: JobColumns;
}

function varchar(length: number): string {
  return `VARCHAR(${String(length)})`;
}

const keepRow = 'ON CONFLICT (name, unique_key) DO UPDATE SET unique_key = excluded.unique_key';
const keepSchedule = 'ON CONFLICT (name) DO NOTHING';
const serverColumns: JobColumns = {
  id: 'CHAR(36)',
  text: varchar,
  key: varchar(200),
  priority: 'SMALLINT',
  moment: 'BIGINT',
};

const dialects = new Map<string, JobsDialect>([
  [
    'sqlite',
    {
      now: "CAST(strftime('%s', 'now') AS INTEGER) * 1000 + CAST(substr(strftime('%f', 'now'), 4) AS INTEGER)",
      keepRow,
      keepSchedule,
      holdsRows: false,
      // One writer at a time: the second one waits.
      deadlocks: [],
      columns: { id: 'TEXT', text: () => 'TEXT', key: 'TEXT', priority: 'INTEGER', moment: 'INTEGER' },
    },
  ],
  [
    'postgres',
    {
      now: 'CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT)',
      keepRow,
      keepSchedule,
      holdsRows: true,
      deadlocks: ['40P01', '40001'],
      columns: serverColumns,
    },
  ],
  [
    'mysql',
    {
      now: "TIMESTAMPDIFF(MICROSECOND, '1970-01-01', UTC_TIMESTAMP(3)) DIV 1000",
      // INSERT IGNORE would hide the other errors too.
      keepRow: 'ON DUPLICATE KEY UPDATE unique_key = unique_key',
      keepSchedule: 'ON DUPLICATE KEY UPDATE name = name',
      holdsRows: true,
      deadlocks: ['ER_LOCK_DEADLOCK'],
      // The default collation takes `A` and `a` for one key.
      columns: { ...serverColumns, key: `${varchar(200)} CHARACTER SET ascii COLLATE ascii_bin` },
    },
  ],
]);

/** What the database of a driver writes its own way. Throws for a driver other than those of Orbel. */
export function dialectOf({ name }: DatabaseDriver): JobsDialect {
  const dialect = dialects.get(name);

  if (dialect === undefined) {
    throw new TypeError(`The driver ${name} has no background jobs: they need SQLite, PostgreSQL or MySQL.`);
  }

  return dialect;
}

/** Reads the time of the database, in milliseconds since 1970. */
export async function readNow(queries: Pick<Queries, 'getExecutor'>, { now }: JobsDialect): Promise<number> {
  const { rows } = await sql<{ moment: number | string }>`SELECT ${sql.raw(now)} AS moment`.execute(queries);

  // PostgreSQL gives a BIGINT as a text.
  return Number(rows[0]?.moment);
}
