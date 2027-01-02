import type { Answer } from "../application/read.ts";
import { shownFields } from "../application/view.ts";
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

  const shown = shownBy(answer, given);

  if (shown === undefined) {
    throw new WrongAnswer(
      `${addressOf(endpoint)}: the action gave back something else than its view.`,
    );
  }

  return {
    status: endpoint.status,
    content: writeJson(shown),
    headers: headersOf(shown, path, endpoint),
  };
}

/** A mistake of the project: the types of TypeScript were gone around. */
class WrongAnswer extends TypeError {}

/** Only what the view describes: another field could be a secret. */
function shownBy(answer: Answer, given: unknown): object | undefined {
  if ("fields" in answer) {
    return answer.accepts(given)
      ? shownFields(answer.fields, given)
      : undefined;
  }

  return answer.accepts(given)
    ? {
        items: given.items.map((one) => shownFields(answer.item.fields, one)),
        nextCursor: given.nextCursor,
      }
    : undefined;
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
