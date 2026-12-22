import type { DatabaseDriver } from '../database/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import type { Fields } from './rows.ts';

type Convert = (value: unknown) => unknown;

/** How a field is written in a column, and read from it. */
interface Column {
  readonly write: Convert;
  readonly read: Convert;
}

const asIs: Convert = (value) => value;

/** Converts a text, and leaves any other value as it is. */
function ofText(convert: (text: string) => unknown): Convert {
  return (value) => (typeof value === 'string' ? convert(value) : value);
}

// A time without a zone is in UTC, as every time that this module writes. PostgreSQL shortens a zone to its hours.
function toInstant(text: string): string {
  const zoned = /(z|[+-]\d\d(:?\d\d)?)$/i.test(text) ? text : `${text}Z`;

  return new Date(zoned.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString();
}

const json: Column = {
  write: (value) => (value === null ? null : JSON.stringify(value)),
  read: ofText((text) => JSON.parse(text)),
};
const number: Column = { write: asIs, read: ofText(Number) };
const boolean: Column = { write: asIs, read: (value) => (typeof value === 'number' ? value !== 0 : value) };

function columnsOf({ toTime }: DatabaseDriver): ReadonlyMap<unknown, Column> {
  const time: Column = { write: ofText((text) => toTime(toInstant(text))), read: ofText(toInstant) };

  return new Map([
    ['array', json],
    ['object', json],
    ['integer', number],
    ['number', number],
    ['boolean', boolean],
    ['time', time],
  ]);
}

// A time is a text for JSON, and a type of its own for a database.
function typeOf({ type, format }: JsonSchema): unknown {
  return format === 'date-time' ? 'time' : type;
}

/** The types that a field may have, `null` among them. */
function typesOf(schema: JsonSchema): readonly unknown[] {
  const choices = schema['anyOf'] as readonly JsonSchema[] | undefined;

  return choices?.flatMap(typesOf) ?? [typeOf(schema)].flat();
}

// A field of several types says nothing of its column.
function columnOf(schema: JsonSchema, columns: ReadonlyMap<unknown, Column>): Column {
  const types = typesOf(schema).filter((type) => type !== 'null');

  return columns.get(types.length === 1 && types[0]) ?? { write: asIs, read: asIs };
}

/**
 * Converts the fields of a model to the columns of its table, and back: a boolean may be 0 or 1 in a column, a list or
 * an object is JSON, a decimal may be a text, and a time is in UTC.
 */
export class Columns {
  readonly #columns: ReadonlyMap<string, Column>;
  readonly #nullable: ReadonlySet<string>;

  constructor(fields: Readonly<Record<string, JsonSchema>>, driver: DatabaseDriver) {
    const schemas = Object.entries(fields);
    const columns = columnsOf(driver);

    this.#columns = new Map(schemas.map(([name, schema]) => [name, columnOf(schema, columns)]));
    this.#nullable = new Set(schemas.filter(([, schema]) => typesOf(schema).includes('null')).map(([name]) => name));
  }

  /** The values of the columns, from fields that the model has. */
  write(values: Fields): Fields {
    return Object.fromEntries(
      Object.entries(values).map(([name, value]) => [name, this.#columns.get(name)?.write(value)]),
    );
  }

  /** The fields of a row. A column that the model does not have is left out, as is a `NULL` for an optional field. */
  read(row: Fields): Fields {
    const known = Object.entries(row).filter(([name, value]) => this.#has(name, value));

    return Object.fromEntries(known.map(([name, value]) => [name, this.#columns.get(name)?.read(value)]));
  }

  #has(name: string, value: unknown): boolean {
    return value === null ? this.#nullable.has(name) : this.#columns.has(name);
  }
}
