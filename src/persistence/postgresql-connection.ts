import type { Client } from "pg";
import { answerWithin } from "./answer-limit.ts";
import type { Answer, Connection } from "./connection.ts";
import { ANSWER_SECONDS } from "./engine-limits.ts";
import type { Statement } from "./statement.ts";

const BOOLEAN = 16;
/** `bigint`, `smallint`, `integer`, and the sum of them, `numeric`. */
const INTEGERS: ReadonlySet<number> = new Set([20, 21, 23, 1_700]);
const FLOATS: ReadonlySet<number> = new Set([700, 701]);
const WHOLE_NUMBER = /^-?\d+$/;

type Row = Record<string, unknown>;

export class PostgreSqlConnection implements Connection {
  readonly #client: Client;
  #isOpen = true;

  constructor(client: Client) {
    const close = (): void => {
      this.#isOpen = false;
    };
    this.#client = client;
    // Without the first one, an error while nobody asks stops the program.
    client.on("error", close);
    client.on("end", close);
  }

  get isOpen(): boolean {
    return this.#isOpen;
  }

  async run(sql: string): Promise<void> {
    await answerWithin(ANSWER_SECONDS, this.#client.query(sql));
  }

  async query(statement: Statement): Promise<Answer> {
    const { rows, rowCount } = await answerWithin(
      ANSWER_SECONDS,
      this.#client.query<Row>(statement.withNumberedPlaces(), [
        ...statement.values,
      ]),
    );

    return { rows, count: rowCount ?? 0 };
  }

  close(): void {
    this.#isOpen = false;
    this.#client.connection.stream.destroy();
  }
}

/** The driver would give a date with the clock of this machine. */
export function columnReader(type: number): (text: string) => unknown {
  if (type === BOOLEAN) {
    return (text) => text === "t";
  }

  if (INTEGERS.has(type)) {
    return (text) => (WHOLE_NUMBER.test(text) ? BigInt(text) : text);
  }

  return FLOATS.has(type) ? Number : String;
}
