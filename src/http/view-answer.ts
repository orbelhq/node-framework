import { isPage } from "../application/page.ts";
import type { Answer } from "../application/read.ts";
import { type AnyView, shownFields } from "../application/view.ts";
import { wrongFieldIn } from "../domain/field-type.ts";
import { addressOf, type Endpoint } from "../routing/endpoint.ts";
import { writeJson } from "./json.ts";
import type { OutgoingResponse } from "./outgoing-response.ts";

/** Without content, or the JSON of what the action gave back. */
export function answerWith(
  given: unknown,
  path: string,
  endpoint: Endpoint,
): OutgoingResponse {
  const { answer } = endpoint.call;

  if (answer === undefined) {
    return { status: 204, content: "", headers: new Map() };
  }

  const shown = shownBy(answer, given, addressOf(endpoint));

  return {
    status: endpoint.status,
    content: writeJson(shown),
    headers: headersOf(shown, path, endpoint),
  };
}

/** A mistake of the project: the types of TypeScript were gone around. */
class WrongAnswer extends TypeError {}

function shownBy(answer: Answer, given: unknown, address: string): object {
  if (!("item" in answer)) {
    return shownAlone(answer, given, address);
  }

  if (!isPage(given)) {
    throw new WrongAnswer(`${address}: the read did not give back a page.`);
  }

  return {
    items: given.items.map((one) => shownAlone(answer.item, one, address)),
    nextCursor: given.nextCursor,
  };
}

/** Only what the view describes: another field could be a secret. */
function shownAlone(view: AnyView, given: unknown, address: string): object {
  if (typeof given !== "object" || given === null) {
    throw new WrongAnswer(`${address}: the action did not give back its view.`);
  }

  const shown = shownFields(view.fields, given);
  const wrong = wrongFieldIn(view.fields, shown);

  if (wrong !== undefined) {
    throw new WrongAnswer(`${address}: the view has a wrong "${wrong}".`);
  }

  return shown;
}

function headersOf(
  shown: object,
  path: string,
  { status, conditions }: Endpoint,
): ReadonlyMap<string, string> {
  const headers = new Map([["Content-Type", "application/json"]]);

  if (conditions.etag !== undefined) {
    headers.set("ETag", `"${Reflect.get(shown, conditions.etag)}"`);
  }

  if (status === 201) {
    const id = encodeURIComponent(String(Reflect.get(shown, "id")));
    headers.set("Location", `${path}/${id}`);
  }

  return headers;
}
