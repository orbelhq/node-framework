import { InvalidDecimal, WrongCalculation } from "./decimal-error.ts";
import { type RoundingMode, roundedQuotient } from "./rounding.ts";
import { splitUnits } from "./splitting.ts";

/** Without a limit, one very long number would keep the processor busy. */
const MAX_DIGITS = 100;

/** A number has at least one digit before the point. */
const MAX_PLACES = MAX_DIGITS - 1;

/** The digits of the exact result, before it is rounded. */
const MAX_POWER_DIGITS = 20_000;

const WRITTEN = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;
/** It begins where the zeros begin, or a long text would take minutes. */
const LAST_ZEROS = /(?<!0)0+$/;

/** An exact number: a `number` of JavaScript would lose digits. */
export class Decimal {
  /** Written in one way only: `1.250` is `1.25`. */
  readonly value: string;
  readonly #units: bigint;
  readonly #places: number;

  constructor(value: string | number) {
    const [, sign = "", whole = "", decimals = ""] = partsOf(value);
    const places = decimals.replace(LAST_ZEROS, "");

    if (whole.length + places.length > MAX_DIGITS) {
      throw new InvalidDecimal(`A number has at most ${MAX_DIGITS} digits.`);
    }

    this.#units = BigInt(sign + whole + places);
    this.#places = places.length;
    this.value = written(this.#units, this.#places);
    Object.freeze(this);
  }

  static sum(numbers: readonly Decimal[]): Decimal {
    return numbers.reduce((sum, one) => sum.plus(one), new Decimal(0));
  }

  plus(other: Decimal): Decimal {
    const places = Math.max(this.#places, other.#places);

    return fromUnits(this.#unitsAt(places) + other.#unitsAt(places), places);
  }

  minus(other: Decimal): Decimal {
    return this.plus(other.negated());
  }

  times(other: Decimal): Decimal {
    return fromUnits(this.#units * other.#units, this.#places + other.#places);
  }

  dividedBy(divisor: Decimal, places: number, rounding: RoundingMode): Decimal {
    checkPlaces(places);
    checkDivisor(divisor);
    const dividend = this.#units * powerOfTen(divisor.#places + places);
    const units = divisor.#units * powerOfTen(this.#places);

    return fromUnits(roundedQuotient(dividend, units, rounding), places);
  }

  /** It has the sign of the number: what remains of -7 divided by 3 is -1. */
  remainder(divisor: Decimal): Decimal {
    checkDivisor(divisor);
    const places = Math.max(this.#places, divisor.#places);

    return fromUnits(this.#unitsAt(places) % divisor.#unitsAt(places), places);
  }

  power(exponent: number, places: number, rounding: RoundingMode): Decimal {
    checkPlaces(places);

    if (!Number.isSafeInteger(exponent) || exponent < 0) {
      throw new WrongCalculation(
        "A power is a whole number, 0 or more. Divide 1 by the positive power.",
      );
    }

    if (this.value.length * exponent > MAX_POWER_DIGITS) {
      throw new InvalidDecimal("This power is too large to be calculated.");
    }

    const units = this.#units ** BigInt(exponent) * powerOfTen(places);
    const divisor = powerOfTen(this.#places * exponent);

    return fromUnits(roundedQuotient(units, divisor, rounding), places);
  }

  rounded(places: number, rounding: RoundingMode): Decimal {
    return this.dividedBy(new Decimal(1), places, rounding);
  }

  /**
   * `[70, 30]` gives two unequal parts, whose sum is the number itself.
   * What the division leaves goes to the first parts, one unit each.
   */
  split(weights: readonly number[], places: number): readonly Decimal[] {
    checkPlaces(places);

    if (this.#places > places) {
      throw new WrongCalculation(
        `${this.value} has more than ${places} decimals. Round it before it is split.`,
      );
    }

    return splitUnits(this.#unitsAt(places), weights).map((units) =>
      fromUnits(units, places),
    );
  }

  /** Below 0, 0 or above 0, as `sort` expects. */
  compareTo(other: Decimal): number {
    const places = Math.max(this.#places, other.#places);
    const difference = this.#unitsAt(places) - other.#unitsAt(places);

    return Number(difference > 0n) - Number(difference < 0n);
  }

  isLessThan(other: Decimal): boolean {
    return this.compareTo(other) < 0;
  }

  isGreaterThan(other: Decimal): boolean {
    return this.compareTo(other) > 0;
  }

  equals(other: Decimal): boolean {
    return this.value === other.value;
  }

  isZero(): boolean {
    return this.#units === 0n;
  }

  isWhole(): boolean {
    return this.#places === 0;
  }

  isNegative(): boolean {
    return this.#units < 0n;
  }

  negated(): Decimal {
    return fromUnits(-this.#units, this.#places);
  }

  absolute(): Decimal {
    return this.isNegative() ? this.negated() : this;
  }

  toJSON(): string {
    return this.value;
  }

  toString(): string {
    return this.value;
  }

  /** Otherwise `price < limit` would always be false, without an error. */
  valueOf(): never {
    throw new WrongCalculation(
      "Write one.plus(other) or one.isLessThan(other): + and < lose digits.",
    );
  }

  /** The number, counted in the smallest unit of these decimals. */
  #unitsAt(places: number): bigint {
    return this.#units * powerOfTen(places - this.#places);
  }
}

/** The sign, the digits before the point, and those after it. */
function partsOf(value: string | number): readonly string[] {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new WrongCalculation(
      'A number is whole, or a text such as "0.3": 0.3 has already lost digits.',
    );
  }

  const parts = WRITTEN.exec(String(value));

  if (parts === null) {
    throw new InvalidDecimal();
  }

  return parts;
}

function fromUnits(units: bigint, places: number): Decimal {
  return new Decimal(written(units, places));
}

function written(units: bigint, places: number): string {
  const isNegative = units < 0n;
  const digits = String(isNegative ? -units : units).padStart(places + 1, "0");
  const point = digits.length - places;
  const decimals = places === 0 ? "" : `.${digits.slice(point)}`;

  return `${isNegative ? "-" : ""}${digits.slice(0, point)}${decimals}`;
}

function powerOfTen(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

function checkDivisor(divisor: Decimal): void {
  if (divisor.isZero()) {
    throw new WrongCalculation("A number cannot be divided by 0.");
  }
}

function checkPlaces(places: number): void {
  if (!Number.isInteger(places) || places < 0 || places > MAX_PLACES) {
    throw new WrongCalculation(
      `A result has from 0 to ${MAX_PLACES} decimals, not ${places}.`,
    );
  }
}
