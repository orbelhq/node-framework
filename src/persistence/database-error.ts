export type Failure =
  | "duplicate"
  /** Two transactions waited for each other: this one can start again. */
  | "deadlock"
  | "lock timeout"
  /** All the connections of this program were used for too long (P17). */
  | "no connection"
  | "connection lost"
  /** Nobody knows whether everything is stored. */
  | "commit unknown"
  | "wrong value"
  | "missing table"
  | "other";

/** What a database said, without what it quotes of the data. */
export interface Refusal {
  readonly failure: Failure;
  /** The one of the database, such as `23505`. */
  readonly code: string;
  /** The unique key that refused, when one did. */
  readonly key?: string;
}

/** The sentence of the database can quote what a person sent: it is not here. */
export class DatabaseError extends Error {
  readonly failure: Failure;
  readonly code: string;
  readonly key: string;

  constructor(
    { failure, code, key = "" }: Refusal,
    sql: string,
    options?: ErrorOptions,
  ) {
    const text = sql.replaceAll(/\s+/g, " ").trim();
    super(`The database refused (${code}, ${failure}): ${text}`, options);
    this.failure = failure;
    this.code = code;
    this.key = key;
  }
}

/** Waiting changes nothing: a person corrects the address or the server. */
export class UnusableDatabase extends Error {}

/** Nothing when the driver gives no such field. */
export function errorField(error: unknown, name: string): unknown {
  return typeof error === "object" && error !== null
    ? Reflect.get(error, name)
    : undefined;
}
