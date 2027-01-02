import { type Fields, type FieldType, isClass } from "../domain/field-type.ts";
import { withoutOptions } from "./optional-field.ts";

const CAPITAL = /(?<!^)[A-Z]/g;
const LAST_WORD = /_id$/;

/** `placedAt` is kept in `placed_at`. */
export function columnName(field: string): string {
  return field.replaceAll(CAPITAL, "_$&").toLowerCase();
}

/** `order` for the identifier "OrderId". Empty when nothing names the thing. */
export function thingOf(fields: Fields): string {
  const id = new Map(Object.entries(fields)).get("id");

  return id === undefined ? "" : thingNamedBy(withoutOptions(id));
}

function thingNamedBy(id: FieldType): string {
  return isClass(id) || id.form.kind !== "identifier"
    ? ""
    : columnName(id.form.name).replace(LAST_WORD, "");
}
