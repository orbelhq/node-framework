import { Decimal } from "../domain/decimal.ts";
import { ANY_TEXT } from "../domain/field.ts";
import type { Form } from "../domain/field-type.ts";
import { built, whole } from "./built-value.ts";
import {
  choiceReader,
  integerReader,
  type ReadValue,
  readBoolean,
  readTime,
  textReader,
} from "./value.ts";

type FormOfSeveral = { readonly kind: "list" | "object" };
type FormOfAnother = { readonly kind: "optional" | "example" };

/** What is sent as one value, never as a list or an object. */
export type SingleForm = Exclude<Form, FormOfSeveral | FormOfAnother>;

const readDecimal = whole(textReader(ANY_TEXT), (digits, path) =>
  built(() => new Decimal(String(digits)), path),
);

/** In an address, a number and a boolean are written as a text. */
export function isNeverText(form: SingleForm): boolean {
  return form.kind === "choice"
    ? typeof form.choices[0] === "number"
    : form.kind === "integer" || form.kind === "boolean";
}

export function singleReader(form: SingleForm): ReadValue {
  switch (form.kind) {
    case "text":
      return textReader(form);
    case "identifier":
      return textReader(ANY_TEXT);
    case "integer":
      return integerReader(form);
    case "boolean":
      return readBoolean;
    case "choice":
      return choiceReader(form.choices);
    case "time":
      return readTime;
    case "decimal":
      return readDecimal;
  }
}
