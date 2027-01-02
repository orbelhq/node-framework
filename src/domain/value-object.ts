import { type DescribedType, FIELDS, type Fields } from "./field-type.ts";
import { Immutable, type ImmutableClass } from "./immutable.ts";

/** A value without an identity: two with the same fields are the same. */
export function ValueObject<const Shape extends Fields>(
  fields: Shape,
): ImmutableClass<Shape> & DescribedType;
export function ValueObject(fields: Fields): object {
  const [only = "", ...others] = Object.keys(fields);
  const isSingle = others.length === 0;

  abstract class Value extends Immutable {
    static readonly [FIELDS] = fields;

    constructor(values: object) {
      super(fields, values);
    }

    /** One field is written alone, several as an object (C27). */
    toJSON(): unknown {
      return isSingle ? writtenInJson(Reflect.get(this, only)) : { ...this };
    }
  }

  return Value;
}

/** One field is shown alone, several as an object (C27). */
export function isSingleValue(value: object): boolean {
  return isValueObject(value) && Object.keys(value).length === 1;
}

/** A field can have the name "constructor", so the object is not asked. */
export function isValueObject(value: object): boolean {
  const parent: object | null = Object.getPrototypeOf(value);
  const type: unknown = parent?.constructor;

  return typeof type === "function" && FIELDS in type;
}

/** JSON asks `toJSON` only once, so it would not ask the field. */
function writtenInJson(value: unknown): unknown {
  return writesItself(value) ? value.toJSON() : value;
}

function writesItself(value: unknown): value is { toJSON(): unknown } {
  return typeof value === "object" && value !== null && "toJSON" in value;
}
