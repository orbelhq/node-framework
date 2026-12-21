/** A JSON Schema (draft 2020-12), as OpenAPI 3.1 embeds it. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** One reason to refuse a value: the path of the field, empty for the value itself, and what it must be. */
export interface Issue {
  readonly path: string;
  readonly message: string;
}

/** The value of a check that passed, typed, or every issue of one that failed. */
export type Outcome<T> = { readonly value: T } | { readonly issues: readonly Issue[] };

/** The type of the values a schema accepts: `type CreateParams = Infer<typeof CreateParams>`. */
export type Infer<S> = S extends Schema<infer T> ? T : never;

/** One value of a query string, of the environment or of a form, before a schema reads it. */
export type Sent = string | File;

/** The value of a key sent once; an empty text when it was not sent. */
export function firstOf([value = '']: readonly Sent[]): Sent {
  return value;
}

/** The outcome of a value refused for one reason. */
export function refuse(message: string): { readonly issues: readonly Issue[] } {
  return { issues: [{ path: '', message }] };
}

/** The outcome of a value of the wrong type: `null` is named, as a field that may hold it says so. */
export function refuseType(value: unknown, expected: string): { readonly issues: readonly Issue[] } {
  return refuse(value === null ? 'must not be null' : expected);
}

/** Describes a value once: its TypeScript type, its validation and its JSON Schema. A schema never changes. */
export abstract class Schema<T> {
  /** Checks a value that came from outside. */
  abstract check(value: unknown): Outcome<T>;

  /** The JSON Schema of the value, for the OpenAPI document. */
  abstract jsonSchema(): JsonSchema;

  /** What an object makes of a field that is missing: an issue, nothing, or a default value. */
  absent(): readonly Outcome<T>[] {
    return [refuse('is required')];
  }

  /** The value that the texts of a query string, or the files of a form, stand for, not checked yet. */
  read(sent: readonly Sent[]): unknown {
    return sent[0];
  }

  /** The value with its declared fields only, in the order of the schema: what a response shows. */
  shape(value: T): unknown {
    return value;
  }

  /** A field that may be missing. */
  optional(): OptionalSchema<T> {
    return new OptionalSchema(this);
  }

  /** A field that takes this value when it is missing. */
  default(value: T): DefaultSchema<T> {
    return new DefaultSchema(this, value);
  }

  /** A value that may be `null`. */
  nullable(): NullableSchema<T> {
    return new NullableSchema(this);
  }
}

/** A schema around another one, which it follows but for what it overrides. */
abstract class WrapperSchema<T> extends Schema<T> {
  protected readonly inner: Schema<T>;

  constructor(inner: Schema<T>) {
    super();
    this.inner = inner;
  }

  check(value: unknown): Outcome<T> {
    return this.inner.check(value);
  }

  jsonSchema(): JsonSchema {
    return this.inner.jsonSchema();
  }

  override read(sent: readonly Sent[]): unknown {
    return this.inner.read(sent);
  }

  override shape(value: T): unknown {
    return this.inner.shape(value);
  }
}

/** A field that an object may leave out. */
export class OptionalSchema<T> extends WrapperSchema<T> {
  // Tells this schema from the others in the types: only such a field may be missing from the object.
  readonly isOptional = true;

  override absent(): readonly Outcome<T>[] {
    return [];
  }

  override optional(): this {
    return this;
  }
}

/** A field that has a value when an object leaves it out. */
export class DefaultSchema<T> extends WrapperSchema<T> {
  readonly #value: T;

  constructor(inner: Schema<T>, value: T) {
    super(inner);
    this.#value = value;
  }

  override absent(): readonly Outcome<T>[] {
    return [{ value: this.#value }];
  }

  override jsonSchema(): JsonSchema {
    return { ...super.jsonSchema(), default: this.#value };
  }
}

/** A value that may be `null`. */
export class NullableSchema<T> extends Schema<T | null> {
  readonly #present: Schema<T>;

  constructor(present: Schema<T>) {
    super();
    this.#present = present;
  }

  check(value: unknown): Outcome<T | null> {
    return value === null ? { value } : this.#present.check(value);
  }

  jsonSchema(): JsonSchema {
    return { anyOf: [this.#present.jsonSchema(), { type: 'null' }] };
  }

  override read(sent: readonly Sent[]): unknown {
    return this.#present.read(sent);
  }

  override shape(value: T | null): unknown {
    return value === null ? null : this.#present.shape(value);
  }
}
