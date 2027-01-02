import { InvalidDecimal } from "../domain/decimal-error.ts";
import { Invalid } from "../domain/domain-error.ts";
import {
  accepts,
  type Choices,
  FIELDS,
  type Fields,
  type FieldType,
  type Form,
  isClass,
  isDescribed,
  WrongFieldValue,
} from "../domain/field-type.ts";
import { columnName } from "./column-name.ts";
import { withoutOptions } from "./optional-field.ts";
import type { Row } from "./row.ts";

export interface Column {
  readonly name: string;
  readonly canBeEmpty: boolean;
}

/** Where a field is, and how it is read again. */
export interface StoredField {
  readonly columns: readonly Column[];
  readonly read: (row: Row) => unknown;
}

type Values = Readonly<Record<string, unknown>>;

/** @param name the one of its column, or the beginning of several */
export function storedField(type: FieldType, name: string): StoredField {
  const inner = withoutOptions(type);
  const column = { name, canBeEmpty: accepts(type, null) };

  return isClass(inner)
    ? storedValue(inner, column)
    : storedAlone(inner.form, column);
}

export function valuesIn(
  fields: ReadonlyMap<string, StoredField>,
  row: Row,
): Values {
  return Object.fromEntries(
    Array.from(fields, ([name, field]) => [name, field.read(row)]),
  );
}

/** A table that was changed by hand does not bring a wrong value in (C27). */
export function builtWith(type: FieldType, values: Values): object {
  if (!isDescribed(type)) {
    return Object.freeze(values);
  }

  try {
    return Reflect.construct(type, [values]);
  } catch (error) {
    throw isRefusal(error) ? new WrongStoredValue(type.name, error) : error;
  }
}

function isRefusal(error: unknown): boolean {
  return (
    error instanceof Invalid ||
    error instanceof InvalidDecimal ||
    error instanceof WrongFieldValue
  );
}

/** The caller is not wrong: the database is. */
export class WrongStoredValue extends Error {
  constructor(name: string, cause?: unknown) {
    super(`The database holds a value that ${name} refuses.`, { cause });
  }
}

function storedValue(type: FieldType, column: Column): StoredField {
  if (!isDescribed(type)) {
    throw new NotStored(column.name);
  }

  const parts = partsOf(type[FIELDS], column.name);
  const [first, ...others] = [...parts.values()].flatMap(
    (part) => part.columns,
  );

  if (first === undefined || first.canBeEmpty) {
    throw new EmptyFirstField(type.name);
  }

  return {
    columns: [first, ...others].map((one) => ({
      name: one.name,
      canBeEmpty: one.canBeEmpty || column.canBeEmpty,
    })),
    read: (row) =>
      column.canBeEmpty && row.isEmpty(first.name)
        ? null
        : builtWith(type, valuesIn(parts, row)),
  };
}

/** One field takes the column of its value. */
function partsOf(
  fields: Fields,
  name: string,
): ReadonlyMap<string, StoredField> {
  const all = Object.entries(fields);

  return new Map(
    all.map(([field, type]) => [
      field,
      storedField(
        type,
        all.length === 1 ? name : `${name}_${columnName(field)}`,
      ),
    ]),
  );
}

function storedAlone(form: Form, column: Column): StoredField {
  const read = reader(form, column.name);

  return {
    columns: [column],
    read: (row) =>
      column.canBeEmpty && row.isEmpty(column.name) ? null : read(row),
  };
}

function reader(form: Form, column: string): (row: Row) => unknown {
  switch (form.kind) {
    case "text":
    case "identifier":
      return (row) => row.text(column);
    case "integer":
    case "boolean":
    case "decimal":
    case "time":
      return (row) => row[form.kind](column);
    case "choice":
      return choiceReader(form.choices, column);
    default:
      throw new NotStored(column);
  }
}

function choiceReader(
  choices: Choices,
  column: string,
): (row: Row) => string | number {
  return typeof choices[0] === "number"
    ? (row): number => row.integer(column)
    : (row): string => row.text(column);
}

/** A mistake of the project. */
class NotStored extends Error {
  constructor(column: string) {
    super(
      `The field of the column ${column} cannot be stored. Write text(), or a ValueObject (D1).`,
    );
  }
}

/** A mistake of the project. */
class EmptyFirstField extends Error {
  constructor(name: string) {
    super(
      `The first field of ${name} is never empty: an empty column says that there is no value (C27).`,
    );
  }
}
