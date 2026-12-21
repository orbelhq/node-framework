import type { JsonSchema } from './schema.ts';
import { type Rule, ScalarSchema, withRule } from './scalar.ts';

// The address syntax of the HTML standard, with a domain of two labels or more.
const label = '[a-z\\d](?:[a-z\\d-]{0,61}[a-z\\d])?';
const emailPattern = new RegExp(`^[\\w.!#$%&'*+/=?^\`{|}~-]+@${label}(?:\\.${label})+$`, 'i');
const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const datetimePattern =
  /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

// RFC 5321 limits an address to 254 characters, which also bounds the work of the pattern.
function isEmail(text: string): boolean {
  return text.length <= 254 && emailPattern.test(text);
}

function isWebUrl(text: string): boolean {
  return /^https?:\/\//i.test(text) && URL.canParse(text);
}

// A day that does not exist, such as 2026-02-30, reads as another day or as none.
function isDate(text: string): boolean {
  const day = new Date(`${text}T00:00:00Z`);

  return datePattern.test(text) && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

function isDatetime(text: string): boolean {
  return datetimePattern.test(text) && isDate(text.slice(0, 10));
}

// A character is a code point, as JSON Schema counts them; the length in UTF-16 units is never smaller.
function countCharacters(text: string): number {
  return Array.from(text).length;
}

/** A text, never empty. */
export class TextSchema extends ScalarSchema<string> {
  protected readonly expected = 'must be a string';

  protected accepts(value: unknown): value is string {
    return typeof value === 'string';
  }

  #with(rule: Rule<string>, json: JsonSchema): TextSchema {
    return new TextSchema(withRule(this.definition, rule, json));
  }

  /** At least this many characters. */
  min(length: number): TextSchema {
    const holds = (text: string): boolean => countCharacters(text) >= length;

    return this.#with({ holds, message: `must be at least ${String(length)} characters` }, { minLength: length });
  }

  /** At most this many characters. */
  max(length: number): TextSchema {
    const holds = (text: string): boolean => text.length <= length || countCharacters(text) <= length;

    return this.#with({ holds, message: `must be at most ${String(length)} characters` }, { maxLength: length });
  }

  /** An email address. */
  email(): TextSchema {
    return this.#with({ holds: isEmail, message: 'must be a valid email address' }, { format: 'email' });
  }

  /** An http or https URL. */
  url(): TextSchema {
    return this.#with({ holds: isWebUrl, message: 'must be a valid http or https URL' }, { format: 'uri' });
  }

  /** A UUID. */
  uuid(): TextSchema {
    return this.#with({ holds: (text) => uuidPattern.test(text), message: 'must be a UUID' }, { format: 'uuid' });
  }

  /** A day of the calendar, such as `2026-12-31`. */
  date(): TextSchema {
    return this.#with({ holds: isDate, message: 'must be a date such as 2026-12-31' }, { format: 'date' });
  }

  /** A date and time with its offset (RFC 3339), such as `2026-12-31T20:00:00Z`. */
  datetime(): TextSchema {
    const message = 'must be a date and time such as 2026-12-31T20:00:00Z';

    return this.#with({ holds: isDatetime, message }, { format: 'date-time' });
  }
}

/** A text that is not empty: an empty one is a field that was not filled. */
export function string(): TextSchema {
  const filled = { holds: (text: string) => text !== '', message: 'is required' };

  return new TextSchema({ json: { type: 'string', minLength: 1 }, rules: [filled] });
}
