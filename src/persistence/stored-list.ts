import {
  FIELDS,
  type Fields,
  type FieldType,
  isClass,
  isDescribed,
} from "../domain/field-type.ts";
import { columnName } from "./column-name.ts";
import { withoutOptions } from "./optional-field.ts";
import { Row } from "./row.ts";
import type { Source } from "./source.ts";
import { Statement } from "./statement.ts";
import { builtWith } from "./stored-field.ts";
import { StoredLine } from "./stored-line.ts";

/** SQLite takes the fewest values in one statement: 32,766. */
const MOST_OWNERS = 30_000;

/** The list of a thing, in its own table: `order_lines`, by `order_id`. */
export class StoredList {
  readonly #item: FieldType;
  readonly #line: StoredLine;
  readonly #owner: string;
  readonly #sql: string;

  constructor(item: FieldType, thing: string, field: string) {
    const table = `${thing}_${columnName(field)}`;
    this.#item = withoutOptions(item);
    this.#owner = `${thing}_id`;
    this.#line = new StoredLine(fieldsOf(this.#item, table), [
      "position",
      this.#owner,
    ]);
    const columns = [
      this.#owner,
      ...this.#line.columns.map(({ name }) => name),
    ];
    this.#sql = `SELECT ${columns.join(", ")} FROM ${table}
WHERE ${this.#owner} IN (?) ORDER BY ${this.#owner}, position`;
  }

  /** The items of each thing, in one question for many of them. */
  async itemsOf(
    owners: readonly string[],
    source: Source,
  ): Promise<ReadonlyMap<string, readonly object[]>> {
    const items = new Map<string, readonly object[]>();

    for (let first = 0; first < owners.length; first += MOST_OWNERS) {
      const some = owners.slice(first, first + MOST_OWNERS);
      const found = await source.rows(new Statement(this.#sql, [some]));
      const rows = found.map((values) => new Row(values));
      const groups = Map.groupBy(rows, (row) => row.text(this.#owner));

      for (const [owner, lines] of groups) {
        items.set(owner, Object.freeze(lines.map((row) => this.#built(row))));
      }
    }

    return items;
  }

  #built(row: Row): object {
    return builtWith(this.#item, this.#line.values(row));
  }
}

function fieldsOf(item: FieldType, table: string): Fields {
  if (isDescribed(item)) {
    return item[FIELDS];
  }

  if (isClass(item) || item.form.kind !== "object") {
    throw new SimpleItem(table);
  }

  return item.form.fields;
}

/** A mistake of the project. */
class SimpleItem extends Error {
  constructor(table: string) {
    super(
      `The list of the table ${table} needs a ValueObject or a view({…}) for each line (D1).`,
    );
  }
}
