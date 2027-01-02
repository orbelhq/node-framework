import type { RowValues } from "./row.ts";
import type { Statement } from "./statement.ts";

/** Where the reads are made. */
export interface Source {
  rows(statement: Statement): Promise<readonly RowValues[]>;
}
