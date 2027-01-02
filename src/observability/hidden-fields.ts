import { HIDDEN } from "./json-line.ts";

const ALWAYS = [
  "password",
  "secret",
  "token",
  "authorization",
  "cookie",
  "credential",
  "api_key",
  "private_key",
  "email",
  "phone",
  "iban",
  "card_number",
  "pin",
  "otp",
] as const;

const FIELD_NAME = /^[a-z0-9]+(?:[_.-][a-z0-9]+)*$/i;
const WORD_START = /(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g;
const BETWEEN_WORDS = /[^a-zA-Z0-9\u0080-\uffff]+/g;

/** The fields that a log never shows, whatever they hold. */
export class HiddenFields {
  readonly #pattern: RegExp;

  /** What `LOG_HIDDEN_FIELDS` adds, with commas between the names. */
  constructor(more = "") {
    const added = more === "" ? [] : more.split(",").map(addedWords);
    const names = [...ALWAYS, ...added].map(pattern).join("|");

    this.#pattern = new RegExp(`_(?:${names})_`);
  }

  hide(name: string, value: unknown): unknown {
    return this.#pattern.test(`_${words(name)}_`) ? HIDDEN : value;
  }
}

class WrongHiddenField extends RangeError {
  constructor(name: string) {
    super(
      `LOG_HIDDEN_FIELDS holds "${name}". Write names of fields with commas between them, such as birth_date,address.`,
    );
  }
}

function addedWords(name: string): string {
  const field = name.trim();

  if (!FIELD_NAME.test(field)) {
    throw new WrongHiddenField(name);
  }

  return words(field);
}

/** `passWord` is read as `pass_word`, and stays the word `password`. */
function pattern(name: string): string {
  return Array.from(name).join("_?");
}

/** `customerPhone`, `customer.phone` and `Customer-Phone` are the same words. */
function words(name: string): string {
  return name
    .replaceAll(WORD_START, "_")
    .replaceAll(BETWEEN_WORDS, "_")
    .toLowerCase();
}
