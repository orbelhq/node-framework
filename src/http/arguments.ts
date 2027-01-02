import type { FieldType } from "../domain/field-type.ts";
import { addressOf, type Endpoint } from "../routing/endpoint.ts";
import { textIn } from "../routing/percent-encoding.ts";
import { valueNamesIn } from "../routing/place-check.ts";
import { WrongRoute } from "../routing/route.ts";
import { FieldPath } from "../validation/faults.ts";
import type { JsonObject, JsonValue } from "../validation/json-value.ts";
import { ObjectReader } from "../validation/object-reader.ts";
import { Schema } from "../validation/schema.ts";
import type { ReadValue } from "../validation/value.ts";
import { readQueryString } from "./query-string.ts";
import { invalidInput } from "./refusals.ts";

/** What a caller sent to a route that matches its address. */
export interface Received {
  /** The values of the address, in its order. */
  readonly values: readonly string[];
  readonly query: string;
  readonly body: JsonObject;
  /** By name in small letters. */
  readonly headers: Readonly<Record<string, string | undefined>>;
}

interface Identifier {
  readonly name: string;
  readonly read: ReadValue;
}

/** Turns a request into what the action receives after the caller. */
export class Arguments {
  readonly #endpoint: Endpoint;
  readonly #ids: readonly Identifier[];
  /** The values of the address that the input holds. */
  readonly #inInput: readonly string[];
  readonly #input: ObjectReader;
  readonly #readsQuery: boolean;

  constructor(endpoint: Endpoint) {
    const { ids, input } = endpoint.call;
    const names = valueNamesIn(endpoint.path);

    this.#endpoint = endpoint;
    this.#inInput = names.slice(ids.length);
    this.#readsQuery = ["GET", "DELETE"].includes(endpoint.method);

    try {
      this.#ids = identifiersIn(names, ids);
      this.#input =
        input === undefined
          ? new ObjectReader([])
          : this.#schema().input(input);
    } catch (cause) {
      const correction = "its action has a field that nobody can send.";
      throw new WrongRoute(addressOf(endpoint), correction, { cause });
    }
  }

  read(received: Received): readonly unknown[] {
    const path = FieldPath.root();
    const ids = received.values.flatMap((value, position) => {
      const id = this.#ids[position];

      return id === undefined ? [] : [id.read(value, path.in(id.name))];
    });
    const input = this.#input.readFields(this.#fieldsOf(received, path), path);

    if (path.isRefused) {
      throw invalidInput(path.faults);
    }

    return this.#endpoint.call.input === undefined ? ids : [...ids, input];
  }

  #schema(): Schema {
    const fromAddress = this.#inInput.map((name) => [name, name] as const);

    return new Schema({
      isText: this.#readsQuery,
      maxPage: this.#endpoint.conditions.maxPage,
      elsewhere: new Map([
        ...this.#endpoint.conditions.headers,
        ...fromAddress,
      ]),
    });
  }

  #fieldsOf(received: Received, path: FieldPath): JsonObject {
    const query = readQueryString(received.query);
    const [sent, misplaced] = this.#readsQuery
      ? [query, received.body]
      : [received.body, query];
    const elsewhere = this.#sentElsewhere(received);
    const wrong = [...sent.keys()].filter((name) => elsewhere.has(name));

    for (const name of new Set([...misplaced.keys(), ...wrong])) {
      path.in(name).refuse("unknown_field", "is not known here");
    }

    return new Map(
      [...sent, ...elsewhere].filter(
        (field): field is [string, JsonValue] => field[1] !== undefined,
      ),
    );
  }

  /** By the name that the caller writes, also when it is missing. */
  #sentElsewhere({
    values,
    headers,
  }: Received): ReadonlyMap<string, JsonValue | undefined> {
    const names = [...this.#endpoint.conditions.headers.values()];

    return new Map([
      ...names.map((name) => [name, headerIn(headers, name)] as const),
      ...this.#inInput.map(
        (name, position) =>
          [name, values[this.#ids.length + position]] as const,
      ),
    ]);
  }
}

/** An empty header says nothing. */
function headerIn(
  headers: Received["headers"],
  name: string,
): string | undefined {
  const key = name.toLowerCase();
  const sent = Object.hasOwn(headers, key) ? headers[key] : undefined;

  return sent === undefined || sent === "" ? undefined : textIn(sent);
}

function identifiersIn(
  names: readonly string[],
  ids: readonly FieldType[],
): readonly Identifier[] {
  const schema = new Schema({ isText: true });

  return names.flatMap((name, position) => {
    const id = ids[position];

    return id === undefined ? [] : [{ name, read: schema.value(id, name) }];
  });
}
