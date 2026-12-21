import type { JsonSchema } from './schema.ts';
import { type Rule, ScalarSchema, withRule } from './scalar.ts';

// The type without its parameters: `text/csv; charset=utf-8` is `text/csv`.
function mediaTypeOf({ type }: File): string {
  return type.replace(/;.*$/s, '').trim().toLowerCase();
}

/**
 * A file sent in a form. Its name and its type are the words of the client: never use the name as a path, and look at
 * the content before trusting the type.
 */
export class FileSchema extends ScalarSchema<File> {
  protected readonly expected = 'must be a file';

  protected accepts(value: unknown): value is File {
    return value instanceof File;
  }

  #with(rule: Rule<File>, json: JsonSchema): FileSchema {
    return new FileSchema(withRule(this.definition, rule, json));
  }

  /** At most this many bytes. */
  max(bytes: number): FileSchema {
    return this.#with({ holds: ({ size }) => size <= bytes, message: `must be at most ${String(bytes)} bytes` }, {});
  }

  /** One of these media types: `file().types('image/png', 'image/jpeg')`. */
  types(...types: readonly string[]): FileSchema {
    const holds = (sent: File): boolean => types.includes(mediaTypeOf(sent));

    return this.#with(
      { holds, message: `must be of type ${types.join(', ')}` },
      { contentMediaType: types.join(', ') },
    );
  }
}

/** A file, in the fields of a `form`. */
export function file(): FileSchema {
  return new FileSchema({ json: { type: 'string', format: 'binary' }, rules: [] });
}
