import { integer, optional, text } from "../domain/field.ts";
import { type Field, type Fields, holdsFields } from "../domain/field-type.ts";

const USUAL_PAGE = 20;
export const MAX_PAGE = 100;

/** The page that a caller asks for: `limit` and `cursor`. */
export interface PageRequest {
  readonly limit: number;
  readonly cursor: string;
}

const fields: Fields = {
  limit: optional(integer(1, MAX_PAGE), USUAL_PAGE),
  cursor: optional(text(), ""),
};

export const pageRequest: Field<PageRequest> = {
  form: { kind: "object", fields },
  accepts: (value): value is PageRequest => holdsFields(fields, value),
};

/** For a route that says `maxPageSize`. */
export function pageFields(max: number): Fields {
  const limit = integer(1, max);

  return { ...fields, limit: optional(limit, Math.min(USUAL_PAGE, max)) };
}
