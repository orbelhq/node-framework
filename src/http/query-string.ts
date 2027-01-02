import { percentDecoded } from "../routing/percent-encoding.ts";
import type { JsonObject, JsonValue } from "../validation/json-value.ts";

/** A name that is there twice has a list, which no field accepts. */
export function readQueryString(query: string): JsonObject {
  const values = new Map<string, JsonValue>();

  for (const pair of query.split("&").filter((one) => one !== "")) {
    const [name = "", ...value] = pair.split("=");
    const key = decoded(name);
    const isTwice = values.has(key);
    values.set(key, isTwice ? [] : decoded(value.join("=")));
  }

  return values;
}

function decoded(written: string): string {
  return percentDecoded(written.replaceAll("+", " "));
}
