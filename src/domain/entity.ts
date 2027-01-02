import type { Fields, FieldType } from "./field-type.ts";
import { Immutable, type ImmutableClass } from "./immutable.ts";

interface IdentifiedFields extends Fields {
  readonly id: FieldType;
}

/** What has an identity inside an aggregate, such as an installment. */
export function Entity<const Shape extends IdentifiedFields>(
  fields: Shape,
): ImmutableClass<Shape>;
export function Entity(fields: Fields): object {
  abstract class Identified extends Immutable {
    constructor(values: object) {
      super(fields, values);
    }
  }

  return Identified;
}
