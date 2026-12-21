import { issuesOf, valueOf, within } from './outcome.ts';
import { type Infer, type JsonSchema, OptionalSchema, type Outcome, refuseType, Schema, type Sent } from './schema.ts';

/** The schemas of the fields of an object, by name. */
export type Fields = Readonly<Record<string, Schema<unknown>>>;

type OptionalNames<F extends Fields> = {
  [Name in keyof F]: F[Name] extends OptionalSchema<unknown> ? Name : never;
}[keyof F];

type Flat<T> = { [Name in keyof T]: T[Name] };

/** The type of an object of these fields: an optional one may be missing. */
export type ObjectOf<F extends Fields> = Flat<
  { readonly [Name in Exclude<keyof F, OptionalNames<F>>]: Infer<F[Name]> } & {
    readonly [Name in OptionalNames<F>]?: Infer<F[Name]>;
  }
>;

/** The same fields, each of them optional. */
export type PartialFields<F extends Fields> = { readonly [Name in keyof F]: OptionalSchema<Infer<F[Name]>> };

type Entry = readonly [name: string, value: unknown];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nameEntry(name: string, outcome: Outcome<unknown>): Outcome<Entry> {
  return 'value' in outcome ? { value: [name, outcome.value] } : { issues: within(name, outcome) };
}

function checkField(name: string, schema: Schema<unknown>, value: unknown): readonly Outcome<Entry>[] {
  const outcomes = value === undefined ? schema.absent() : [schema.check(value)];

  return outcomes.map((outcome) => nameEntry(name, outcome));
}

function isRequired(schema: Schema<unknown>): boolean {
  return schema.absent().some((outcome) => 'issues' in outcome);
}

/** An object with declared fields. A field that is not declared is left out, never refused. */
export class ObjectSchema<F extends Fields> extends Schema<ObjectOf<F>> {
  readonly #fields: readonly (readonly [name: string, schema: Schema<unknown>])[];

  constructor(fields: F) {
    super();
    this.#fields = Object.entries(fields);
  }

  check(value: unknown): Outcome<ObjectOf<F>> {
    if (!isRecord(value)) {
      return refuseType(value, 'must be an object');
    }

    const outcomes = this.#fields.flatMap(([name, schema]) => checkField(name, schema, value[name]));
    const issues = outcomes.flatMap(issuesOf);

    return issues.length > 0 ? { issues } : { value: Object.fromEntries(outcomes.flatMap(valueOf)) as ObjectOf<F> };
  }

  jsonSchema(): JsonSchema {
    const properties = Object.fromEntries(this.#fields.map(([name, schema]) => [name, schema.jsonSchema()]));
    const required = this.#fields.filter(([, schema]) => isRequired(schema)).map(([name]) => name);

    return { type: 'object', properties, ...(required.length > 0 && { required }) };
  }

  /** The declared fields of a query string, of the environment or of a form, not checked yet. */
  readFields(valuesOf: (name: string) => readonly Sent[]): Readonly<Record<string, unknown>> {
    const read = this.#fields.map(([name, schema]) => ({ name, schema, sent: valuesOf(name) }));
    const present = read.filter(({ sent }) => sent.length > 0);

    return Object.fromEntries(present.map(({ name, schema, sent }) => [name, schema.read(sent)]));
  }

  override shape(value: ObjectOf<F>): unknown {
    const record: Readonly<Record<string, unknown>> = value;
    const declared = this.#fields.filter(([name]) => record[name] !== undefined);

    return Object.fromEntries(declared.map(([name, schema]) => [name, schema.shape(record[name])]));
  }

  /** The same object with every field optional: the body of a `PATCH`, which changes the fields sent. */
  partial(): ObjectSchema<PartialFields<F>> {
    return new ObjectSchema(this.optionalFields());
  }

  protected optionalFields(): PartialFields<F> {
    return Object.fromEntries(this.#fields.map(([name, schema]) => [name, schema.optional()])) as PartialFields<F>;
  }
}

/** An object with these fields: `object({ name: string().max(80) })`. */
export function object<const F extends Fields>(fields: F): ObjectSchema<F> {
  return new ObjectSchema(fields);
}
