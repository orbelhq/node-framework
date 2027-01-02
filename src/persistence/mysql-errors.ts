import { errorField, type Failure, type Refusal } from "./database-error.ts";

const KEY = / for key '(?:\w+\.)?(\w+)'$/;
/** The server gives them. The network gives a negative one, and the driver none. */
const SMALLEST_OF_THE_SERVER = 1_000;
const CONNECTION_FAILURE = "08006";

const FAILURES: ReadonlyMap<number, Failure> = new Map([
  [1062, "duplicate"],
  [1146, "missing table"],
  [1213, "deadlock"],
  [1292, "wrong value"],
  [1525, "wrong value"],
  [3988, "wrong value"],
  [1205, "lock timeout"],
  [3572, "lock timeout"],
  [1053, "connection lost"],
  [4031, "connection lost"],
]);

/** What an error of MySQL means. */
export function mySqlRefusal(error: unknown): Refusal {
  const number = Number(errorField(error, "errno") ?? 0);

  if (number < SMALLEST_OF_THE_SERVER) {
    return { failure: "connection lost", code: CONNECTION_FAILURE };
  }

  return {
    failure: FAILURES.get(number) ?? "other",
    code: String(number),
    key: KEY.exec(String(errorField(error, "message")))?.[1] ?? "",
  };
}
