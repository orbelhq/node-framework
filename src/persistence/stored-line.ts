import type { Fields } from "../domain/field-type.ts";
import { columnName } from "./column-name.ts";
import type { Row } from "./row.ts";
import {
  type Column,
  type StoredField,
  storedField,
  valuesIn,
} from "./stored-field.ts";

/** The fields of one line of a table. */
export class StoredLine {
  readonly columns: readonly Column[];
  readonly #fields: ReadonlyMap<string, StoredField>;

  /** @param kept the columns that the core needs for itself */
  constructor(fields: Fields, kept: readonly string[] = []) {
    this.#fields = new Map(
      Object.entries(fields).map(([name, type]) => [
        name,
        storedField(type, columnName(name)),
      ]),
    );
    this.columns = [...this.#fields.values()].flatMap(({ columns }) => columns);
    refuseTwoUses([...kept, ...this.columns.map(({ name }) => name)]);
  }

  values(row: Row): Readonly<Record<string, unknown>> {
    return valuesIn(this.#fields, row);
  }
}

function refuseTwoUses(columns: readonly string[]): void {
  const twice = columns.find((name, place) => columns.indexOf(name) < place);

  if (twice !== undefined) {
    throw new ColumnUsedTwice(twice);
  }
}

/** A mistake of the project. */
class ColumnUsedTwice extends Error {
  constructor(column: string) {
    super(
      `The column ${column} has two uses. Give its field another name (D1).`,
    );
  }
}
