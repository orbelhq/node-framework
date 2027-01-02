import { type Field, type FieldType, isClass } from "../domain/field-type.ts";

/** The field that `optional(…)` or `example(…)` surrounds. */
export function withoutOptions(
  type: FieldType,
): Field<unknown> | Exclude<FieldType, Field<unknown>> {
  return !isClass(type) && "type" in type.form
    ? withoutOptions(type.form.type)
    : type;
}
