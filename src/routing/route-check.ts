import { MAX_PAGE } from "../application/page-request.ts";
import type { Answer } from "../application/read.ts";
import { type FieldType, type Form, isClass } from "../domain/field-type.ts";
import { addressOf, type Endpoint } from "./endpoint.ts";
import { placeFault, valueNamesIn } from "./place-check.ts";
import { WrongRoute } from "./route.ts";

const PART = "[a-z0-9]+(?:-[a-z0-9]+)*";
const VALUE = "\\{[a-z][A-Za-z0-9]*\\}";
const ADDRESS = new RegExp(`^/v[1-9]\\d*(?:/${PART}|/${VALUE})+$`);

/** Refuses at the start what no request could use. */
export function checkEndpoint(endpoint: Endpoint): void {
  const correction =
    pathFault(endpoint) ??
    placeFault(endpoint) ??
    statusFault(endpoint) ??
    answerFault(endpoint);

  if (correction !== undefined) {
    throw new WrongRoute(addressOf(endpoint), correction);
  }
}

function pathFault({ path }: Endpoint): string | undefined {
  const names = valueNamesIn(path);
  const isRight = ADDRESS.test(path) && new Set(names).size === names.length;

  return isRight
    ? undefined
    : "write the version, then plural names in small letters, such as /v1/order-items/{itemId}.";
}

function statusFault({ status, call }: Endpoint): string | undefined {
  if (status === 204 && call.answer !== undefined) {
    return "204 has no content, so its action has no view.";
  }

  return status === 201 && !hasField(call.answer, "id", "identifier")
    ? "its view shows its id, an identifier: Location ends with it."
    : undefined;
}

function answerFault({ call, conditions }: Endpoint): string | undefined {
  const isPage = call.answer !== undefined && "item" in call.answer;

  if (!isPage && conditions.maxPage !== MAX_PAGE) {
    return "maxPageSize() is for a list, that gives back a page.";
  }

  if (isPage && !hasField(call.answer, "id", "identifier")) {
    return "its view shows its id, an identifier: the next page starts after it.";
  }

  return etagFault(conditions.etag, isPage ? undefined : call.answer);
}

function etagFault(
  etag: string | undefined,
  answer: Answer | undefined,
): string | undefined {
  return etag === undefined || hasField(answer, etag, "integer")
    ? undefined
    : `etag("${etag}") names a field of the view that is an integer, such as "version".`;
}

function hasField(
  answer: Answer | undefined,
  name: string,
  kind: Form["kind"],
): boolean {
  if (answer === undefined) {
    return false;
  }

  const { fields } = "item" in answer ? answer.item : answer;
  const type = Object.hasOwn(fields, name) ? fields[name] : undefined;

  return type !== undefined && kindOf(type) === kind;
}

/** A field that can be missing is not always there. */
function kindOf(type: FieldType): Form["kind"] | undefined {
  if (isClass(type)) {
    return;
  }

  return type.form.kind === "example" ? kindOf(type.form.type) : type.form.kind;
}
