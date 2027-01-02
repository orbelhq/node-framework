import { hasLength, isBetween } from "../domain/field.ts";
import type { Choices, Limits } from "../domain/field-type.ts";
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

export function textReader(limits: Limits): ReadValue {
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

    return hasLength(sent, limits)
      ? sent
      : refuseLength(path, limits, "characters");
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

/** All the choices have the type of the first one. */
export function choiceReader(choices: Choices): ReadValue {
  const known: ReadonlySet<unknown> = new Set(choices);
  const isNumber = typeof choices[0] === "number";

  return (sent, path) => {
    if (typeof sent !== typeof choices[0]) {
      const expected = isNumber ? "a whole number" : "a text";

      return path.refuse("wrong_type", `must be ${expected}`);
    }

    return known.has(sent)
      ? sent
      : path.refuse("unknown_choice", `must be one of: ${choices.join(", ")}`, {
          choices,
        });
  };
}

export function listReader(readItem: ReadValue, limits: Limits): ReadValue {
  return (sent, path) => {
    if (!Array.isArray(sent)) {
      return path.refuse("wrong_type", "must be a list");
    }

    return isBetween(sent.length, limits)
      ? Object.freeze(
          sent.map((item, position) => readItem(item, path.in(position))),
        )
      : refuseLength(path, limits, "items");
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

function refuseLength(path: FieldPath, limits: Limits, unit: string): void {
  const { min, max } = limits;

  path.refuse("wrong_length", `must have ${min} to ${max} ${unit}`, {
    min,
    max,
  });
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
