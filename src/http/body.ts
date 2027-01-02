import type { JsonObject } from "../validation/json-value.ts";
import { readJsonObject } from "./json-body.ts";
import { Problem } from "./problem.ts";
import type { Request } from "./request.ts";

const JSON_TYPE = /^application\/json\s*(?:;|$)/i;

/** The fields that the body holds, none when it is empty. */
export async function readBody(
  request: Request,
  maxBytes: number,
): Promise<JsonObject> {
  const body = await request.receive(maxBytes);

  if (body.length === 0) {
    return new Map();
  }

  if (!JSON_TYPE.test(request.header("content-type"))) {
    throw new Problem(
      415,
      "unsupported_media_type",
      "The body must be application/json.",
    );
  }

  return readJsonObject(body, maxBytes);
}
