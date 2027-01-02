import type { FieldPath } from "./faults.ts";
import type { JsonObject, JsonValue } from "./json-value.ts";
import type { ReadValue } from "./value.ts";

export interface ReceivedField {
  /** As the caller writes it. */
  readonly name: string;
  /** Where the value goes. */
  readonly property: string;
  readonly read: ReadValue;
  readonly isRequired: boolean;
  readonly whenMissing: unknown;
}

export type BuildObject = (values: object, path: FieldPath) => unknown;

/** Makes one object of several fields, or says each one that is wrong. */
export class ObjectReader {
  readonly #fields: readonly ReceivedField[];
  readonly #groups: ReadonlyMap<string, ObjectReader>;
  readonly #build: BuildObject;
  /** As the caller writes them. */
  readonly names: ReadonlySet<string>;

  /** The fields of a group are sent beside the others, such as `cursor`. */
  constructor(
    fields: readonly ReceivedField[],
    groups: ReadonlyMap<string, ObjectReader> = new Map(),
    build: BuildObject = (values) => Object.freeze(values),
  ) {
    this.#fields = fields;
    this.#groups = groups;
    this.#build = build;
    this.names = distinct([
      ...fields.map(({ name }) => name),
      ...[...groups.values()].flatMap((group) => [...group.names]),
    ]);
  }

  readonly read: ReadValue = (sent, path) =>
    sent instanceof Map
      ? this.readFields(sent, path)
      : path.refuse("wrong_type", "must be an object");

  readFields(sent: JsonObject, path: FieldPath): unknown {
    const values = this.#values(sent, path);

    for (const name of sent.keys()) {
      if (!this.names.has(name)) {
        path.in(name).refuse("unknown_field", "is not known");
      }
    }

    return path.isRefused ? undefined : this.#build(values, path);
  }

  #values(sent: JsonObject, path: FieldPath): object {
    const own = this.#fields.map((field) => [
      field.property,
      readField(field, sent.get(field.name), path.in(field.name)),
    ]);
    const grouped = [...this.#groups].map(([property, group]) => [
      property,
      Object.freeze(group.#values(sent, path)),
    ]);

    return Object.fromEntries([...own, ...grouped]);
  }
}

/** A mistake of the project, found at the start. */
export class WrongInput extends Error {}

function distinct(names: readonly string[]): ReadonlySet<string> {
  const known = new Set<string>();

  for (const name of names) {
    if (known.has(name)) {
      throw new WrongInput(`Two fields are sent as "${name}". Rename one.`);
    }

    known.add(name);
  }

  return known;
}

function readField(
  { read, isRequired, whenMissing }: ReceivedField,
  sent: JsonValue | undefined,
  path: FieldPath,
): unknown {
  if (sent !== undefined) {
    return read(sent, path);
  }

  return isRequired ? path.refuse("required", "is required") : whenMissing;
}
