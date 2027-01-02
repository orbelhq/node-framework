import { Decimal } from "./decimal.ts";
import {
  accepts,
  type Choices,
  type Field,
  type FieldType,
  frozenCopy,
  type Limits,
  type ValueOf,
} from "./field-type.ts";

export const ANY_TEXT: Limits = { min: 0, max: 10_000 };
/** What one character takes at most in a text of JavaScript. */
const MAX_UNITS = 2;
const MAX_LIST_LENGTH = 1_000;

export function text(min = ANY_TEXT.min, max = ANY_TEXT.max): Field<string> {
  const limits = checkedLimits("text", min, max);

  return {
    form: { kind: "text", ...limits },
    accepts: (value): value is string =>
      typeof value === "string" && hasLength(value, limits),
  };
}

export function integer(
  min = Number.MIN_SAFE_INTEGER,
  max = Number.MAX_SAFE_INTEGER,
): Field<number> {
  const limits = checkedLimits("integer", min, max);

  return {
    form: { kind: "integer", ...limits },
    accepts: (value): value is number =>
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      isBetween(value, limits),
  };
}

export function boolean(): Field<boolean> {
  return {
    form: { kind: "boolean" },
    accepts: (value): value is boolean => typeof value === "boolean",
  };
}

export function decimal(): Field<Decimal> {
  return {
    form: { kind: "decimal" },
    accepts: (value): value is Decimal => value instanceof Decimal,
  };
}

export function time(): Field<Temporal.Instant> {
  return {
    form: { kind: "time" },
    accepts: (value): value is Temporal.Instant =>
      value instanceof Temporal.Instant,
  };
}

/** Texts, or whole numbers. */
export function oneOf<const Choice extends string>(
  choices: readonly [Choice, ...Choice[]],
): Field<Choice>;
export function oneOf<const Choice extends number>(
  choices: readonly [Choice, ...Choice[]],
): Field<Choice>;
export function oneOf(choices: Choices): Field<string | number> {
  if (choices.some(isNotExact)) {
    throw new RangeError(
      "oneOf(…) has a number that is not whole, or that is too large.",
    );
  }

  const known: ReadonlySet<unknown> = new Set(choices);

  return {
    form: { kind: "choice", choices },
    accepts: (value): value is string | number => known.has(value),
  };
}

function isNotExact(choice: string | number): boolean {
  return typeof choice === "number" && !Number.isSafeInteger(choice);
}

/** A field that can be missing. It is then `null`, or the value given here. */
export function optional<const Type extends FieldType>(
  type: Type,
): Field<ValueOf<Type> | null>;
export function optional<const Type extends FieldType>(
  type: Type,
  whenMissing: ValueOf<NoInfer<Type>>,
): Field<ValueOf<Type>>;
export function optional(
  type: FieldType,
  whenMissing: unknown = null,
): Field<unknown> {
  const canBeNull = whenMissing === null;

  if (!canBeNull) {
    checkOwnValue("optional", type, whenMissing);
  }

  return {
    form: { kind: "optional", type, whenMissing: frozenCopy(whenMissing) },
    accepts: (value): value is unknown =>
      (canBeNull && value === null) || accepts(type, value),
  };
}

/** A value that nobody could guess, shown in the documentation. */
export function example<const Type extends FieldType>(
  type: Type,
  value: ValueOf<NoInfer<Type>>,
): Field<ValueOf<Type>> {
  checkOwnValue("example", type, value);

  return {
    form: { kind: "example", type, value },
    accepts: (other): other is ValueOf<Type> => accepts(type, other),
  };
}

export function list<const Type extends FieldType>(
  type: Type,
  min = 0,
  max = MAX_LIST_LENGTH,
): Field<readonly ValueOf<Type>[]> {
  const limits = checkedLimits("list", min, max);

  return {
    form: { kind: "list", item: type, ...limits },
    accepts: (value): value is readonly ValueOf<Type>[] =>
      Array.isArray(value) &&
      isBetween(value.length, limits) &&
      Array.from(value).every((item) => accepts(type, item)),
  };
}

class WrongLimits extends RangeError {
  constructor(word: string, min: number, max: number) {
    super(
      `${word}(${min}, ${max}) accepts nothing. Write the smallest first, in whole numbers.`,
    );
  }
}

class WrongOwnValue extends RangeError {
  constructor(word: string) {
    super(`${word}(…) gives a value that its own field refuses.`);
  }
}

function checkOwnValue(word: string, type: FieldType, value: unknown): void {
  if (!accepts(type, value)) {
    throw new WrongOwnValue(word);
  }
}

function checkedLimits(word: string, min: number, max: number): Limits {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) {
    throw new WrongLimits(word, min, max);
  }

  return { min, max };
}

export function isBetween(size: number, { min, max }: Limits): boolean {
  return size >= min && size <= max;
}

/** An emoji is one character, and two units of a text in JavaScript. */
export function hasLength(text: string, limits: Limits): boolean {
  return (
    text.length <= limits.max * MAX_UNITS &&
    isBetween(Array.from(text).length, limits)
  );
}
