import type { Dialect, Kysely, RawBuilder } from 'kysely';

/** The queries of a database, by Kysely: `queries.withTables<{ users: User }>()` types them. */
export type Queries = Kysely<Record<string, Record<string, unknown>>>;

/** A database that a driver opened. Nothing connects before the first query. */
export interface Connection {
  readonly dialect: Dialect;
  /** Runs every statement of a migration inside its transaction. */
  readonly runScript: (transaction: Queries, script: string) => Promise<void>;
}

/** What differs from a database to another. SQLite is included; the project gives the others that it uses. */
export interface DatabaseDriver {
  /** The name that `orbel about` shows. */
  readonly name: string;
  /** How a `DATABASE_URL` of this database starts: `postgres`, before the first colon. */
  readonly schemes: readonly string[];
  readonly open: (url: string) => Connection;
  /** Opens connections that run several statements at once, when those of `open` refuse to. */
  readonly openForScripts?: (url: string) => Connection;
  /** Whether each CREATE, ALTER or DROP stays when its transaction fails. */
  readonly keepsSchemaChanges: boolean;
  /** Whether a constraint refused a write: a unique value, a foreign key or a value that is missing. */
  readonly isConflict: (error: unknown) => boolean;
  /** An id in a query. One too large for the column finds nothing. */
  readonly toId: (id: number) => RawBuilder<number>;
  /** A time in a query, from its text in UTC: `2026-12-22T10:00:00.000Z`. */
  readonly toTime: (time: string) => string;
}
