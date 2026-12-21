/** What the code of a field needs to know of its type. */
interface FieldType {
  /** The type in TypeScript. */
  readonly type: string;
  /** The schema that validates it. */
  readonly input: string;
  /** The schema that shows it. */
  readonly output: string;
  /** Two valid values, for the tests. */
  readonly samples: readonly [first: string, second: string];
}

/** A field of a resource. */
export interface Field extends FieldType {
  readonly name: string;
}

function text(input: string, samples: FieldType['samples']): FieldType {
  return { type: 'string', input, output: 'z.string()', samples };
}

function plain(type: string, schema: string, samples: FieldType['samples']): FieldType {
  return { type, input: schema, output: schema, samples };
}

const types: ReadonlyMap<string, FieldType> = new Map([
  ['string', text('z.string().min(1).max(255)', ["'First'", "'Second'"])],
  ['email', text('z.email().max(254)', ["'first@example.com'", "'second@example.com'"])],
  ['url', text('z.httpUrl()', ["'https://example.com/first'", "'https://example.com/second'"])],
  ['uuid', text('z.uuid()', ["'0b0e7c1e-52b1-4a50-9d0e-0c5d5c9f0a01'", "'0b0e7c1e-52b1-4a50-9d0e-0c5d5c9f0a02'"])],
  ['date', text('z.iso.date()', ["'2026-01-01'", "'2026-01-02'"])],
  ['datetime', text('z.iso.datetime({ offset: true })', ["'2026-01-01T00:00:00Z'", "'2026-01-02T00:00:00Z'"])],
  ['integer', plain('number', 'z.int()', ['1', '2'])],
  ['number', plain('number', 'z.number()', ['1.5', '2.5'])],
  ['boolean', plain('boolean', 'z.boolean()', ['true', 'false'])],
]);

function parseField(written: string): Field {
  const colon = written.indexOf(':');
  const known = types.get(written.slice(colon + 1));

  if (colon < 0 || known === undefined) {
    const list = [...types.keys()].join(', ');

    throw new TypeError(`Write the field ${JSON.stringify(written)} as name:type, with ${list}.`);
  }

  return { name: checkName(written.slice(0, colon)), ...known };
}

// The names that the wire and the code can carry, short enough to stay within a line.
function isFieldName(name: string): boolean {
  return name.length <= 40 && /^[a-z][a-z\d]*(_[a-z\d]+)*$/.test(name) && name !== 'id';
}

function checkName(name: string): string {
  if (!isFieldName(name)) {
    throw new TypeError(
      `${JSON.stringify(name)} is no name of a field: write it as price or in_stock. The id is given.`,
    );
  }

  return name;
}

function hasRepeats(fields: readonly Field[]): boolean {
  return new Set(fields.map(({ name }) => name)).size < fields.length;
}

/** The fields of a command, such as `name:string price:number`. Throws on the first one that is not valid. */
export function parseFields(written: readonly string[]): readonly [Field, ...Field[]] {
  const [first, ...others] = written.map(parseField);

  if (first === undefined) {
    throw new TypeError('Give one field or more, such as name:string.');
  }

  if (hasRepeats([first, ...others])) {
    throw new TypeError('Two fields have the same name.');
  }

  return [first, ...others];
}
