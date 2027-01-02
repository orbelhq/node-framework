import type { Connection as Driver, QueryResult } from "mysql2/promise";
import { answerWithin, NoAnswer } from "./answer-limit.ts";
import type { Answer, Connection } from "./connection.ts";
import { ANSWER_SECONDS } from "./engine-limits.ts";
import type { Statement } from "./statement.ts";

/** Of MySQL. A sum of whole numbers is a `NEWDECIMAL`. */
const INTEGERS: ReadonlySet<string> = new Set([
  "TINY",
  "SHORT",
  "INT24",
  "LONG",
  "LONGLONG",
  "NEWDECIMAL",
]);
const WHOLE_NUMBER = /^-?\d+$/;

/**
 * MySQL limits the time of a read only: it goes on with a write that nobody
 * waits for any more, and keeps its locks. So another connection ends it (P5).
 */
export class MySqlConnection implements Connection {
  readonly #driver: Driver;
  readonly #endStatement: () => Promise<void>;
  #isOpen = true;

  constructor(driver: Driver, endStatement: () => Promise<void>) {
    const close = (): void => {
      this.#isOpen = false;
    };
    this.#driver = driver;
    this.#endStatement = endStatement;
    // Without the first one, an error while nobody asks stops the program.
    driver.on("error", close);
    driver.on("end", close);
  }

  get isOpen(): boolean {
    return this.#isOpen;
  }

  async run(sql: string): Promise<void> {
    await this.#answer(this.#driver.query(sql));
  }

  async query({ sql, values }: Statement): Promise<Answer> {
    const execution = this.#driver.execute<QueryResult>(sql, [...values]);
    const [found] = await this.#answer(execution);

    return answerOf(found);
  }

  close(): void {
    this.#isOpen = false;
    this.#driver.destroy();
  }

  async #answer<Result>(answer: Promise<Result>): Promise<Result> {
    try {
      return await answerWithin(ANSWER_SECONDS, answer);
    } catch (error) {
      throw error instanceof NoAnswer ? await this.#noAnswer() : error;
    }
  }

  /** The answer stays unknown, even when this cannot end the statement. */
  async #noAnswer(): Promise<NoAnswer> {
    try {
      await this.#endStatement();

      return new NoAnswer();
    } catch (cause) {
      return new NoAnswer("The statement can still run.", { cause });
    }
  }
}

/** As the two others give them: a number of JavaScript is not always exact. */
export function wholeNumbers(
  { type }: { readonly type: string },
  next: () => unknown,
): unknown {
  const value = next();

  return INTEGERS.has(type) && WHOLE_NUMBER.test(String(value))
    ? BigInt(String(value))
    : value;
}

function answerOf(found: QueryResult): Answer {
  return Array.isArray(found)
    ? { rows: found.map((row) => ({ ...row })), count: found.length }
    : { rows: [], count: found.affectedRows };
}
