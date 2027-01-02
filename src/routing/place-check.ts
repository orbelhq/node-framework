import { pageRequest } from "../application/page-request.ts";
import { type FieldType, isClass } from "../domain/field-type.ts";
import { isInput } from "./call.ts";
import type { Endpoint } from "./endpoint.ts";

const FIRST_IN_IDS = [
  "its action also receives other fields.",
  "So the first value of the address is in ids,",
  "and the second one is a field of the input, with the same name.",
].join(" ");

/** What is wrong with the places that the action gives to each value. */
export function placeFault(endpoint: Endpoint): string | undefined {
  const names = valueNamesIn(endpoint.path);

  return addressFault(endpoint, names) ?? headerFault(endpoint, names);
}

/** The names between braces, in order. */
export function valueNamesIn(path: string): readonly string[] {
  return [...path.matchAll(/\{(\w+)\}/g)].map(([, name = ""]) => name);
}

function addressFault(
  { call: { ids, input } }: Endpoint,
  names: readonly string[],
): string | undefined {
  if (ids.some(isInput)) {
    return "its input comes last, after the identifiers.";
  }

  if (input === undefined) {
    return ids.length === names.length
      ? undefined
      : "its action receives each value of the address in ids, in the same order.";
  }

  const [first, ...others] = names;
  const fields = fieldNamesIn(input);
  const isRight =
    ids.length === Math.min(1, names.length) &&
    !(first !== undefined && fields.has(first)) &&
    others.every((name) => fields.has(name)) &&
    (others.length === 0 || fieldsIn(input).length > others.length);

  return isRight ? undefined : FIRST_IN_IDS;
}

function headerFault(
  { call: { input }, conditions: { headers } }: Endpoint,
  names: readonly string[],
): string | undefined {
  const fields = fieldNamesIn(input);
  const sent = new Set([...headers.values()].map((name) => name.toLowerCase()));
  const wrong = [...headers].find(
    ([field]) => !fields.has(field) || names.includes(field),
  );

  if (sent.size < headers.size) {
    return "one header gives two fields. Keep one.";
  }

  return wrong === undefined
    ? undefined
    : `header("${wrong[1]}", "${wrong[0]}") names a field of the input that the address leaves free.`;
}

/** Without a page, whose two fields come together from the same place. */
function fieldNamesIn(input: FieldType | undefined): ReadonlySet<string> {
  const names = fieldsIn(input)
    .filter(([, type]) => type !== pageRequest)
    .map(([name]) => name);

  return new Set(names);
}

function fieldsIn(
  input: FieldType | undefined,
): readonly (readonly [string, FieldType])[] {
  const isObject =
    input !== undefined &&
    input !== pageRequest &&
    !isClass(input) &&
    input.form.kind === "object";

  return isObject ? Object.entries(input.form.fields) : [];
}
