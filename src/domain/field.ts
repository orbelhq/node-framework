import { Decimal } from "./decimal.ts";
import type { Immutable } from "./immutable.ts";

const MAX_TEXT_LENGTH = 10_000;
/** What one character takes at most in a text of JavaScript. */
const MAX_UNITS = 2;
const MAX_LIST_LENGTH = 1_000;

/** What a field holds. The types of TypeScript are gone when the program runs. */
export interface Field<Value> {
  readonly accepts: (value: unknown) => value is Value;
}

/** An aggregate is not one: another one names it by its identifier. */
type ImmutableType = abstract new (...values: never) => Immutable;

export type FieldType = Field<unknown> | ImmutableType;

export type Fields = Readonly<Record<string, FieldType>>;

/** The type of what a description describes: `ValueOf<typeof orderStatus>`. */
export type ValueOf<Type> = Type extends abstract new (
  ...values: never
) => infer Value
  ? Value
  : Type extends Field<infer Value>
    ? Value
    : never;

export type ValuesOf<Shape extends Fields> = {
  readonly [Name in keyof Shape]: ValueOf<Shape[Name]>;
};

export function text(min = 0, max = MAX_TEXT_LENGTH): Field<string> {
  checkLimits("text", min, max);

  return {
    accepts: (value): value is string =>
      typeof value === "string" &&
      value.length <= max * MAX_UNITS &&
      isBetween(characters(value), min, max),
  };
}

export function integer(
  min = Number.MIN_SAFE_INTEGER,
  max = Number.MAX_SAFE_INTEGER,
): Field<number> {
  checkLimits("integer", min, max);

  return {
    accepts: (value): value is number =>
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      isBetween(value, min, max),
  };
}

export function boolean(): Field<boolean> {
  return { accepts: (value): value is boolean => typeof value === "boolean" };
}

export function decimal(): Field<Decimal> {
  return { accepts: (value): value is Decimal => value instanceof Decimal };
}

export function time(): Field<Temporal.Instant> {
  return {
    accepts: (value): value is Temporal.Instant =>
      value instanceof Temporal.Instant,
  };
}

export function oneOf<const Choice extends string>(
  choices: readonly [Choice, ...Choice[]],
): Field<Choice> {
  const known: ReadonlySet<unknown> = new Set(choices);

  return { accepts: (value): value is Choice => known.has(value) };
}

/** A field that can hold nothing, which is `null`. */
export function optional<const Type extends FieldType>(
  type: Type,
): Field<ValueOf<Type> | null> {
  return {
    accepts: (value): value is ValueOf<Type> | null =>
      value === null || accepts(type, value),
  };
}

export function list<const Type extends FieldType>(
  type: Type,
  min = 0,
  max = MAX_LIST_LENGTH,
): Field<readonly ValueOf<Type>[]> {
  checkLimits("list", min, max);

  return {
    accepts: (value): value is readonly ValueOf<Type>[] =>
      Array.isArray(value) &&
      isBetween(value.length, min, max) &&
      Array.from(value).every((item) => accepts(type, item)),
  };
}

/** What an object keeps: only its fields, and its own copy of each list. */
export function valuesOf(fields: Fields, given: object): object {
  const values = Object.entries(fields).map(([name, type]) => {
    const value: unknown = Reflect.get(given, name);

    if (!accepts(type, value)) {
      throw new WrongFieldValue(name);
    }

    return [name, frozenCopy(value)];
  });

  return Object.fromEntries(values);
}

/** A mistake of the code, never the answer to a caller. */
export class WrongFieldValue extends TypeError {
  constructor(name: string) {
    super(`The field "${name}" received a value that its type refuses.`);
  }
}

class WrongLimits extends RangeError {
  constructor(word: string, min: number, max: number) {
    super(
      `${word}(${min}, ${max}) accepts nothing. Write the smallest first, in whole numbers.`,
    );
  }
}

function frozenCopy(value: unknown): unknown {
  return Array.isArray(value) ? Object.freeze(value.map(frozenCopy)) : value;
}

function accepts(type: FieldType, value: unknown): boolean {
  return "accepts" in type ? type.accepts(value) : value instanceof type;
}

function checkLimits(word: string, min: number, max: number): void {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) {
    throw new WrongLimits(word, min, max);
  }
}

function isBetween(size: number, min: number, max: number): boolean {
  return size >= min && size <= max;
}

/** An emoji is one character, and two units of a text in JavaScript. */
function characters(value: string): number {
  return Array.from(value).length;
}
