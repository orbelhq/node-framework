/** What was sent, before anything says what it should be. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonNumber
  | readonly JsonValue[]
  | JsonObject;

/** A map, so that no name that is sent can reach the prototype. */
export type JsonObject = ReadonlyMap<string, JsonValue>;

/** Not a whole number, as it was sent: a `number` would lose its digits. */
export class JsonNumber {
  readonly digits: string;

  constructor(digits: string) {
    this.digits = digits;
  }
}
