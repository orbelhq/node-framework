import type { RowValues } from "./row.ts";
import type { Statement } from "./statement.ts";

export interface Answer {
  readonly rows: readonly RowValues[];
  /** How many lines the statement found. */
  readonly count: number;
}

/** What a driver gives, with the same words for each database. */
export interface Connection {
  /** False once the database, or the network, ended it. */
  readonly isOpen: boolean;
  run(sql: string): Promise<void>;
  query(statement: Statement): Promise<Answer>;
  /** At once: the database undoes what it had begun. */
  close(): void;
}
