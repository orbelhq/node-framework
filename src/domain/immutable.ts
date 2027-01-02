import { type Fields, type ValuesOf, valuesOf } from "./field-type.ts";

declare const checked: unique symbol;

export type ImmutableClass<Shape extends Fields> = abstract new (
  values: ValuesOf<Shape>,
) => Immutable & ValuesOf<Shape>;

/** What never changes once it exists, with the fields that it was given. */
export abstract class Immutable {
  /** The compiler refuses a copy made by hand, which nobody checked. */
  declare protected readonly [checked]: true;

  constructor(fields: Fields, given: object) {
    Object.assign(this, valuesOf(fields, given));
    Object.freeze(this);
  }
}
