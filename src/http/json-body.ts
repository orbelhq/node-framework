import {
  JsonNumber,
  type JsonObject,
  type JsonValue,
} from "../validation/json-value.ts";

const MAX_LEVELS = 64;
/** Many small values take far more memory than their text. */
const VALUES_IN_A_MEGABYTE = 50_000;
const MEGABYTE = 2 ** 20;
const ONE_OBJECT = [
  "The body must be one JSON object, in UTF-8,",
  `that says each field once and has ${MAX_LEVELS} levels at most.`,
].join(" ");

const SPACES = new Set(" \t\r\n");
const SIGNS_OF_A_NUMBER = new Set("-+.0123456789eE");
const WHOLE = /^-?\d+$/;

/**
 * One object that says each key once. A filter in front of the API could read
 * the other one.
 *
 * @param maxBytes the size that the route accepts
 */
export function readJsonObject(body: Uint8Array, maxBytes: number): JsonObject {
  const text = decoded(body);
  checkSyntax(text);
  const value = new Reader(text, mostValuesIn(maxBytes)).value(1);

  if (!(value instanceof Map)) {
    throw new WrongJson(ONE_OBJECT);
  }

  return value;
}

export class WrongJson extends Error {}

export class TooManyValues extends Error {}

function mostValuesIn(bytes: number): number {
  const megabytes = Math.max(1, bytes / MEGABYTE);

  return Math.floor(megabytes * VALUES_IN_A_MEGABYTE);
}

function decoded(body: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

  try {
    return utf8.decode(body);
  } catch (cause) {
    throw new WrongJson(ONE_OBJECT, { cause });
  }
}

function checkSyntax(text: string): void {
  try {
    JSON.parse(text);
  } catch (cause) {
    throw new WrongJson(ONE_OBJECT, { cause });
  }
}

/** Node.js accepted the text, so the reader only looks for what it allows. */
class Reader {
  readonly #text: string;
  readonly #mostValues: number;
  #values = 1;
  #position = 0;

  constructor(text: string, mostValues: number) {
    this.#text = text;
    this.#mostValues = mostValues;
  }

  value(level: number): JsonValue {
    this.#skip(SPACES);

    switch (this.#text[this.#position]) {
      case "{":
        return this.#object(level);
      case "[":
        return this.#list(level);
      case '"':
        return this.#string();
      case "t":
        return this.#word("true", true);
      case "f":
        return this.#word("false", false);
      case "n":
        return this.#word("null", null);
      default:
        return this.#number();
    }
  }

  #object(level: number): JsonObject {
    const fields = new Map<string, JsonValue>();

    for (this.#open(level); !this.#isAt("}"); this.#skipComma()) {
      const name = this.#string();

      if (fields.has(name)) {
        throw new WrongJson(ONE_OBJECT);
      }

      this.#skip(SPACES);
      this.#position += 1;
      fields.set(name, this.value(level + 1));
    }

    this.#position += 1;

    return fields;
  }

  #list(level: number): readonly JsonValue[] {
    const items: JsonValue[] = [];

    for (this.#open(level); !this.#isAt("]"); this.#skipComma()) {
      items.push(this.value(level + 1));
    }

    this.#position += 1;

    return items;
  }

  #open(level: number): void {
    if (level > MAX_LEVELS) {
      throw new WrongJson(ONE_OBJECT);
    }

    this.#pass();
  }

  #skipComma(): void {
    this.#skip(SPACES);

    if (this.#isAt(",")) {
      this.#pass();
    }
  }

  /** An empty object takes as much memory as one that holds a value. */
  #pass(): void {
    this.#values += 1;

    if (this.#values > this.#mostValues) {
      throw new TooManyValues();
    }

    this.#position += 1;
    this.#skip(SPACES);
  }

  #string(): string {
    const start = this.#position;
    let end = this.#text.indexOf('"', start + 1);

    while (this.#isEscaped(end)) {
      end = this.#text.indexOf('"', end + 1);
    }

    this.#position = end + 1;
    const written = this.#text.slice(start + 1, end);

    return written.includes("\\") ? unescaped(written) : written;
  }

  #isEscaped(quote: number): boolean {
    let before = quote - 1;

    while (this.#text[before] === "\\") {
      before -= 1;
    }

    return (quote - before) % 2 === 0;
  }

  #word<Value extends boolean | null>(word: string, value: Value): Value {
    this.#position += word.length;

    return value;
  }

  #number(): number | JsonNumber {
    const start = this.#position;
    this.#skip(SIGNS_OF_A_NUMBER);
    const digits = this.#text.slice(start, this.#position);
    const whole = WHOLE.test(digits) ? Number(digits) : Number.NaN;

    return Number.isSafeInteger(whole) ? whole + 0 : new JsonNumber(digits);
  }

  #isAt(sign: string): boolean {
    return this.#text[this.#position] === sign;
  }

  #skip(signs: ReadonlySet<string>): void {
    while (signs.has(this.#text.charAt(this.#position))) {
      this.#position += 1;
    }
  }
}

/** Half of an emoji is not a text, and no other program could read it. */
function unescaped(written: string): string {
  const text: unknown = JSON.parse(`"${written}"`);

  if (typeof text !== "string" || !text.isWellFormed()) {
    throw new WrongJson(ONE_OBJECT);
  }

  return text;
}
