import type { Connection } from "./connection.ts";
import { errorField, type Failure, type Refusal } from "./database-error.ts";
import { Statement } from "./statement.ts";

const BUSY = 5;
const LOCKED = 6;
const CONSTRAINT = 19;
/** The codes of SQLite are more precise above these bits. */
const SIMPLE_CODE = 0xff;
const KEY_IN_SENTENCE = /: index '(\w+)'/;
const COLUMNS_IN_SENTENCE = /(\w+)\.(\w+)(?:, |$)/g;
const KEY_OF_COLUMNS = `SELECT k.name FROM pragma_index_list(?) k WHERE k."unique" = 1
  AND (SELECT group_concat(c.name, ',') FROM pragma_index_info(k.name) c) = ?`;

/** What an error of SQLite means. */
export async function sqliteRefusal(
  error: unknown,
  connection?: Connection,
): Promise<Refusal> {
  const code = codeOf(error);
  const sentence = String(errorField(error, "message"));
  const failure = failureOf(code, sentence);

  return failure === "duplicate"
    ? { failure, code: String(code), key: await keyOf(sentence, connection) }
    : { failure, code: String(code) };
}

/** Another program writes: it is free a moment later. */
export function isBusy(error: unknown): boolean {
  return (codeOf(error) & SIMPLE_CODE) === BUSY;
}

function codeOf(error: unknown): number {
  return Number(errorField(error, "errcode"));
}

function failureOf(code: number, sentence: string): Failure {
  if (sentence.includes("no such table")) {
    return "missing table";
  }

  switch (code & SIMPLE_CODE) {
    case BUSY:
    case LOCKED:
      return "lock timeout";
    case CONSTRAINT:
      return sentence.includes("UNIQUE") ? "duplicate" : "other";
    default:
      return "other";
  }
}

/** SQLite names the columns: the key is the one that holds them. */
async function keyOf(
  sentence: string,
  connection: Connection | undefined,
): Promise<string> {
  const named = KEY_IN_SENTENCE.exec(sentence)?.[1];

  if (named !== undefined) {
    return named;
  }

  const found = [...sentence.matchAll(COLUMNS_IN_SENTENCE)];
  const columns = found.map(([, , column]) => column).join(",");
  const find = new Statement(KEY_OF_COLUMNS, [found[0]?.[1] ?? "", columns]);
  const answer = await connection?.query(find);

  return String(answer?.rows[0]?.name ?? "");
}
