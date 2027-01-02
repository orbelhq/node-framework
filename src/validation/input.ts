import {
  type Field,
  type Fields,
  holdsFields,
  type ValuesOf,
} from "../domain/field-type.ts";

/** What a caller sends to an action, with the limits of each field. */
export function input<const Shape extends Fields>(
  fields: Shape,
): Field<ValuesOf<Shape>> {
  return {
    form: { kind: "object", fields },
    accepts: (value): value is ValuesOf<Shape> => holdsFields(fields, value),
  };
}
