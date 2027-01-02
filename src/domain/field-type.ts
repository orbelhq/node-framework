import type { Immutable } from "./immutable.ts";

/** Where a class of values keeps the description of its fields. */
export const FIELDS: unique symbol = Symbol("fields");

export type Choices = readonly (string | number)[];

/** What a field holds, for whoever reads or shows it. */
export type Form =
  | { readonly kind: "boolean" | "decimal" | "time" }
  | { readonly kind: "identifier"; readonly name: string }
  | ({ readonly kind: "text" | "integer" } & Limits)
  | { readonly kind: "choice"; readonly choices: Choices }
  | ({ readonly kind: "list"; readonly item: FieldType } & Limits)
  | { readonly kind: "object"; readonly fields: Fields }
  | {
      readonly kind: "optional";
      readonly type: FieldType;
      readonly whenMissing: unknown;
    }
  | {
      readonly kind: "example";
      readonly type: FieldType;
      readonly value: unknown;
    };

export interface Limits {
  readonly min: number;
  readonly max: number;
}

/** What a field holds. The types of TypeScript are gone when the program runs. */
export interface Field<Value> {
  readonly accepts: (value: unknown) => value is Value;
  readonly form: Form;
}

/** An aggregate is not one: another one names it by its identifier. */
type ImmutableType = abstract new (...values: never) => Immutable;

/** A class of values, with the description that the core reads. */
export interface DescribedType {
  readonly [FIELDS]: Fields;
}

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

export function frozenCopy(value: unknown): unknown {
  if (Array.isArray(value)) {
    return Object.freeze(value.map(frozenCopy));
  }

  return isPlainObject(value)
    ? Object.freeze(
        Object.fromEntries(
          Object.entries(value).map(([name, one]) => [name, frozenCopy(one)]),
        ),
      )
    : value;
}

/** What `input({…})` describes. An object of a class protects itself. */
function isPlainObject(value: unknown): value is object {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

export function holdsFields(fields: Fields, value: unknown): value is object {
  return (
    typeof value === "object" &&
    value !== null &&
    wrongFieldIn(fields, value) === undefined
  );
}

export function wrongFieldIn(
  fields: Fields,
  value: object,
): string | undefined {
  return Object.entries(fields).find(
    ([name, type]) => !accepts(type, Reflect.get(value, name)),
  )?.[0];
}

export function accepts(type: FieldType, value: unknown): boolean {
  return isClass(type) ? value instanceof type : type.accepts(value);
}

/** A project can name a static method `accepts` or `form`. */
export function isClass(type: FieldType): type is ImmutableType {
  return typeof type === "function";
}

/** An entity is not one: only a value says what it holds. */
export function isDescribed(
  type: FieldType,
): type is FieldType & DescribedType & (abstract new () => unknown) {
  return isClass(type) && FIELDS in type;
}
