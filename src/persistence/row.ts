import type { Decimal } from "../domain/decimal.ts";
import { decimalIn } from "./values.ts";

const TIME =
  /^(?<day>\d{4}-\d\d-\d\d)(?:[ T](?<clock>\d\d:\d\d:\d\d(?:\.\d+)?)(?:\+00|Z)?)?$/;

/** One line, as the database gives it. */
export type RowValues = Readonly<Record<string, unknown>>;

/** One line of an answer. A value of another type is never changed into it. */
export class Row {
  readonly #values: RowValues;

  constructor(values: RowValues) {
    this.#values = values;
  }

  isEmpty(column: string): boolean {
    return this.#value(column) === null;
  }

  text(column: string): string {
    const value = this.#value(column);

    if (typeof value !== "string") {
      throw new WrongColumn(column, "a text");
    }

    return value;
  }

  integer(column: string): number {
    const number = Number(this.#wholeNumber(column));

    if (!Number.isSafeInteger(number)) {
      throw new WrongColumn(column, "a whole number that JavaScript can hold");
    }

    return number;
  }

  /** MySQL and SQLite keep true and false as 1 and 0. */
  boolean(column: string): boolean {
    const value = this.#value(column);

    if (value === true || value === 1n) {
      return true;
    }

    if (value === false || value === 0n) {
      return false;
    }

    throw new WrongColumn(column, "true or false");
  }

  time(column: string): Temporal.Instant {
    const { day, clock = "00:00:00" } =
      TIME.exec(this.text(column))?.groups ?? {};

    try {
      return Temporal.Instant.from(`${day}T${clock}Z`);
    } catch (cause) {
      throw new WrongColumn(column, "a time", { cause });
    }
  }

  /** For a column that keeps a Decimal, or for its sum. A count is an integer. */
  decimal(column: string): Decimal {
    return decimalIn(this.#wholeNumber(column));
  }

  #wholeNumber(column: string): bigint {
    const value = this.#value(column);

    if (typeof value !== "bigint") {
      throw new WrongColumn(column, "a whole number");
    }

    return value;
  }

  #value(column: string): unknown {
    if (!Object.hasOwn(this.#values, column)) {
      throw new TypeError(`The column ${column} was not read.`);
    }

    return this.#values[column];
  }
}

/** The database does not hold what the project says. */
class WrongColumn extends TypeError {
  constructor(column: string, expected: string, options?: ErrorOptions) {
    super(`The column ${column} is not ${expected}.`, options);
  }
}
