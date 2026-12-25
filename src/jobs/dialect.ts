import type { DatabaseDriver } from '../database/index.ts';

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
  /** Whether a selection may hold its rows. SQLite has no `SELECT ... FOR UPDATE`. */
  readonly holdsRows: boolean;
  readonly columns: JobColumns;
}

function varchar(length: number): string {
  return `VARCHAR(${String(length)})`;
}

const keepRow = 'ON CONFLICT (name, unique_key) DO UPDATE SET unique_key = excluded.unique_key';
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
      holdsRows: false,
      columns: { id: 'TEXT', text: () => 'TEXT', key: 'TEXT', priority: 'INTEGER', moment: 'INTEGER' },
    },
  ],
  [
    'postgres',
    {
      now: 'CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT)',
      keepRow,
      holdsRows: true,
      columns: serverColumns,
    },
  ],
  [
    'mysql',
    {
      now: "TIMESTAMPDIFF(MICROSECOND, '1970-01-01', UTC_TIMESTAMP(3)) DIV 1000",
      // INSERT IGNORE would hide the other errors too.
      keepRow: 'ON DUPLICATE KEY UPDATE unique_key = unique_key',
      holdsRows: true,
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
