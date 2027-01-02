import { isBetween, lengthOf } from "../domain/field.ts";
import type { Limits } from "../domain/field-type.ts";
import type { FieldPath } from "./faults.ts";
import type { JsonValue } from "./json-value.ts";

/** Gives the value, or nothing once the path says why it is refused. */
export type ReadValue = (sent: JsonValue, path: FieldPath) => unknown;

/** RFC 3339. The distance from UTC is required, so that nobody guesses it. */
const TIME =
  /^((?!0000)\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:(\.\d{1,6})\d*)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
/** RFC 3339 cannot write another year. */
const YEAR_OF_FOUR_DIGITS = /^(?!0000)\d{4}-/;
const WHOLE_NUMBER = /^(?:0|-?[1-9]\d*)$/;

export function textReader({ min, max }: Limits): ReadValue {
  return (sent, path) => {
    if (typeof sent !== "string") {
      return path.refuse("wrong_type", "must be a text");
    }

    // A database cannot keep a zero byte.
    if (!sent.isWellFormed() || sent.includes("\0")) {
      return path.refuse(
        "wrong_format",
        "must be a text in UTF-8, without a zero byte",
      );
    }

    return isLongEnough(lengthOf(sent), { min, max, unit: "characters" }, path)
      ? sent
      : undefined;
  };
}

export function integerReader({ min, max }: Limits): ReadValue {
  return (sent, path) => {
    if (typeof sent !== "number") {
      return path.refuse("wrong_type", "must be a whole number");
    }

    return isBetween(sent, { min, max })
      ? sent
      : path.refuse("out_of_range", `must be between ${min} and ${max}`, {
          min,
          max,
        });
  };
}

export function readBoolean(sent: JsonValue, path: FieldPath): unknown {
  return typeof sent === "boolean"
    ? sent
    : path.refuse("wrong_type", "must be true or false");
}

export function readTime(sent: JsonValue, path: FieldPath): unknown {
  if (typeof sent !== "string") {
    return path.refuse("wrong_type", "must be a text");
  }

  return (
    timeIn(sent) ??
    path.refuse("invalid_date", "must be a time such as 2027-01-05T09:00:00Z")
  );
}

export function choiceReader(choices: readonly string[]): ReadValue {
  const known: ReadonlySet<JsonValue> = new Set(choices);

  return (sent, path) =>
    known.has(sent)
      ? sent
      : path.refuse("unknown_choice", `must be one of: ${choices.join(", ")}`, {
          choices,
        });
}

export function listReader(readItem: ReadValue, limits: Limits): ReadValue {
  return (sent, path) => {
    if (!Array.isArray(sent)) {
      return path.refuse("wrong_type", "must be a list");
    }

    if (!isLongEnough(sent.length, { ...limits, unit: "items" }, path)) {
      return;
    }

    return sent.map((item, position) => readItem(item, path.in(position)));
  };
}

/** For an address or a header, which only hold texts. */
export function fromText(read: ReadValue): ReadValue {
  return (sent, path) =>
    read(typeof sent === "string" ? written(sent) : sent, path);
}

function written(sent: string): JsonValue {
  if (sent === "true" || sent === "false") {
    return sent === "true";
  }

  const number = WHOLE_NUMBER.test(sent) ? Number(sent) : Number.NaN;

  return Number.isSafeInteger(number) ? number : sent;
}

function isLongEnough(
  size: number,
  { min, max, unit }: Limits & { readonly unit: string },
  path: FieldPath,
): boolean {
  const isRight = isBetween(size, { min, max });

  if (!isRight) {
    path.refuse("wrong_length", `must have ${min} to ${max} ${unit}`, {
      min,
      max,
    });
  }

  return isRight;
}

/** A database keeps six decimals: the others would be lost later. */
function timeIn(sent: string): Temporal.Instant | undefined {
  const [, time, decimals = "", distance] = TIME.exec(sent) ?? [];

  try {
    const instant = Temporal.Instant.from(`${time}${decimals}${distance}`);

    return YEAR_OF_FOUR_DIGITS.test(instant.toString()) ? instant : undefined;
  } catch {
    return;
  }
}
