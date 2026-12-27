/** What the code of a field needs to know of its type. */
interface FieldType {
  /** The schema that validates it. */
  readonly input: string;
  /** The schema that shows it. */
  readonly output: string;
  /** The type of what is stored of it. */
  readonly type: string;
  /** Two valid values, for the tests. */
  readonly samples: readonly [first: string, second: string];
  /** The type of its column, in the SQL of every database; `time` for one that each names its own way. */
  readonly column: string;
}

/** A field of a resource. */
export interface Field extends FieldType {
  readonly name: string;
  /** Whether a row may be stored without it. */
  readonly isNullable: boolean;
  /** Whether a request that creates the resource may leave it out. */
  readonly isOptional: boolean;
}

function text(input: string, column: string, samples: FieldType['samples']): FieldType {
  return { input, output: 'z.string()', type: 'string', samples, column };
}

/** A type whose input and output have the same schema. */
function plain(schema: string, type: string, rest: Pick<FieldType, 'column' | 'samples'>): FieldType {
  return { input: schema, output: schema, type, ...rest };
}

/** The types of a field, by the word that names them in a command. */
export const fieldTypes: ReadonlyMap<string, FieldType> = new Map([
  ['string', text('z.string().min(1).max(255)', 'VARCHAR(255)', ["'First'", "'Second'"])],
  ['email', text('z.email().max(254)', 'VARCHAR(254)', ["'first@example.com'", "'second@example.com'"])],
  ['url', text('z.httpUrl()', 'TEXT', ["'https://example.com/first'", "'https://example.com/second'"])],
  [
    'uuid',
    text('z.uuid()', 'VARCHAR(36)', [
      "'0b0e7c1e-52b1-4a50-9d0e-0c5d5c9f0a01'",
      "'0b0e7c1e-52b1-4a50-9d0e-0c5d5c9f0a02'",
    ]),
  ],
  ['date', plain('z.iso.date()', 'string', { column: 'DATE', samples: ["'2026-01-01'", "'2026-01-02'"] })],
  [
    'datetime',
    plain('z.iso.datetime({ offset: true })', 'string', {
      column: 'time',
      samples: ["'2026-01-01T00:00:00.000Z'", "'2026-01-02T00:00:00.000Z'"],
    }),
  ],
  ['integer', plain('z.int()', 'number', { column: 'BIGINT', samples: ['1', '2'] })],
  ['number', plain('z.number()', 'number', { column: 'DOUBLE PRECISION', samples: ['1.5', '2.5'] })],
  ['boolean', plain('z.boolean()', 'boolean', { column: 'BOOLEAN', samples: ['true', 'false'] })],
]);

function parseField(written: string): Field {
  const colon = written.indexOf(':');
  const known = fieldTypes.get(written.slice(colon + 1));

  if (colon < 0 || known === undefined) {
    const list = [...fieldTypes.keys()].join(', ');

    throw new TypeError(`Write the field ${JSON.stringify(written)} as name:type, with ${list}.`);
  }

  return { name: checkName(written.slice(0, colon)), ...known, isNullable: false, isOptional: false };
}

/** Whether the wire and the code can carry a name, short enough to stay within a line. */
export function isFieldName(name: string): boolean {
  return name.length <= 40 && /^[a-z][a-z\d]*(_[a-z\d]+)*$/.test(name);
}

function checkName(name: string): string {
  if (!isFieldName(name) || name === 'id') {
    throw new TypeError(
      `${JSON.stringify(name)} is no name of a field: write it as price or in_stock. The id is given.`,
    );
  }

  return name;
}

function hasRepeats(fields: readonly Field[]): boolean {
  return new Set(fields.map(({ name }) => name)).size < fields.length;
}

/** Whether there is a field at all. */
export function hasField(fields: readonly Field[]): fields is readonly [Field, ...Field[]] {
  return fields.length > 0;
}

/** The fields of a command, such as `name:string price:number`. Throws on the first one that is not valid. */
export function parseFields(written: readonly string[]): readonly [Field, ...Field[]] {
  const fields = written.map(parseField);

  if (!hasField(fields)) {
    throw new TypeError('Give one field or more, such as name:string.');
  }

  if (hasRepeats(fields)) {
    throw new TypeError('Two fields have the same name.');
  }

  return fields;
}
