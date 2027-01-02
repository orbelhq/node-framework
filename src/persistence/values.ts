import { Decimal } from "../domain/decimal.ts";
import { InvalidDecimal } from "../domain/decimal-error.ts";
import { isSingleValue, isValueObject } from "../domain/value-object.ts";

export type ColumnValue = string | bigint | boolean | null;

/**
 * A decimal is kept as a whole number of millionths: the three databases sort
 * it and add it without a loss, which they do not do with their own numbers.
 */
const PLACES = 6;
const UNITS = new Decimal(10 ** PLACES);
const STORED_TIME = "2027-01-02 03:04:05.678";
/** 18 digits always fit in an integer of a database. */
const LIMIT = new Decimal("1000000000000000000");

/** What a database keeps for a value of the project. */
export function columnValue(value: unknown): ColumnValue {
  switch (typeof value) {
    case "string":
      return storedText(value);
    case "boolean":
    case "bigint":
      return value;
    case "number":
      return storedInteger(value);
    case "object":
      return value === null ? null : storedObject(value);
    default:
      throw new UnknownValue(typeof value);
  }
}

export function decimalIn(units: bigint): Decimal {
  return new Decimal(String(units)).dividedBy(UNITS, PLACES, "halfEven");
}

function storedText(text: string): string {
  if (!text.isWellFormed()) {
    throw new RangeError("A text with half of a character cannot be stored.");
  }

  if (text.includes("\0")) {
    throw new RangeError(
      "A text with the character NUL cannot be stored: a database would cut it there.",
    );
  }

  return text;
}

/** The drivers send a number as one with a point, and a bigint as it is. */
function storedInteger(value: number): bigint {
  if (!Number.isSafeInteger(value)) {
    throw new UnknownValue("number that is not a whole one");
  }

  return BigInt(value);
}

function storedObject(value: object): ColumnValue {
  if (value instanceof Decimal) {
    return storedDecimal(value);
  }

  if (value instanceof Temporal.Instant) {
    return storedTime(value);
  }

  if (!isValueObject(value)) {
    throw new UnknownValue(value.constructor?.name ?? "object");
  }

  if (!isSingleValue(value)) {
    throw new UnknownValue(
      `${value.constructor.name}, which has several fields,`,
    );
  }

  return columnValue(Object.values(value)[0]);
}

function storedDecimal(number: Decimal): bigint {
  const units = number.times(UNITS);

  if (!units.isWhole() || !units.absolute().isLessThan(LIMIT)) {
    throw new InvalidDecimal(
      "A stored number has at most 12 digits before the point and 6 after.",
    );
  }

  return BigInt(units.value);
}

/** The three databases read and sort this form, always in UTC. */
function storedTime(time: Temporal.Instant): string {
  const text = time
    .toString({ fractionalSecondDigits: 3, roundingMode: "floor" })
    .replace("T", " ")
    .replace("Z", "");

  if (text.length !== STORED_TIME.length) {
    throw new RangeError("A stored time is between the years 0000 and 9999.");
  }

  return text;
}

/** A mistake of the code, never the answer to a caller. */
class UnknownValue extends TypeError {
  constructor(type: string) {
    super(
      `A ${type} is not stored. Use a Decimal for a number with a point, and one field of an object (C25, C27).`,
    );
  }
}
