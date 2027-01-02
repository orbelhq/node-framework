import type { Pool } from "./pool.ts";
import type { RowValues } from "./row.ts";
import type { Source } from "./source.ts";
import type { Statement } from "./statement.ts";
import type { Transactions } from "./transactions.ts";

/** A word in a text, in a name between quotes or in a comment changes nothing. */
const TEXTS = /'[^']*'|"[^"]*"|`[^`]*`|--[^\n]*|\/\*[\s\S]*?\*\//g;
const READS = /^[\s(]*(?:SELECT|WITH)\b/i;
/** `INSERT` and `MERGE` have an `INTO`. A second statement can be anything. */
const WRITES = /\b(?:INTO|UPDATE|DELETE)\b|;\s*\S/i;

/** The side that changes nothing (D2). */
export class ReadSide implements Source {
  readonly #pool: Pool;
  readonly #transactions: Transactions;

  constructor(pool: Pool, transactions: Transactions) {
    this.#pool = pool;
    this.#transactions = transactions;
  }

  async rows(statement: Statement): Promise<readonly RowValues[]> {
    // The connection of an action can write, and a pool keeps the settings that
    // a text changes.
    if (writes(statement.sql)) {
      throw new WriteInARead(statement.sql);
    }

    const action = this.#transactions.current;

    // A second connection for each action would block them all when they are many.
    const answer = action?.isOpen
      ? await action.query(statement)
      : await this.#pool.read(statement);

    return answer.rows;
  }
}

function writes(sql: string): boolean {
  const words = sql.replaceAll(TEXTS, "");

  return !READS.test(words) || WRITES.test(words);
}

/** A mistake of the project. */
class WriteInARead extends Error {
  constructor(sql: string) {
    super(
      `A read is one SELECT that changes nothing: "${sql}". Change a thing through its repository (D2).`,
    );
  }
}
