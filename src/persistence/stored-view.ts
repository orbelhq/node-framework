import type { AnyView } from "../application/view.ts";
import { type Fields, type FieldType, isClass } from "../domain/field-type.ts";
import { thingOf } from "./column-name.ts";
import { withoutOptions } from "./optional-field.ts";
import { EmptyOrder } from "./order-by-clause.ts";
import { Row, type RowValues } from "./row.ts";
import type { Source } from "./source.ts";
import { StoredLine } from "./stored-line.ts";
import { StoredList } from "./stored-list.ts";

const BEGINS_WITH_FROM = /^\s*FROM\b/i;

const NO_ITEMS: readonly object[] = Object.freeze([]);

type ItemsOfThings = ReadonlyMap<string, readonly object[]>;

/** Where the fields of a view are in the database. */
export class StoredView {
  /** Such as `order`. Empty when the view does not show its identifier. */
  readonly thing: string;
  readonly #line: StoredLine;
  readonly #lists: ReadonlyMap<string, StoredList>;

  constructor({ fields }: AnyView) {
    this.thing = thingOf(fields);
    const all = Object.entries(fields);
    const alone = all.filter(([, type]) => itemOf(type) === undefined);
    this.#line = new StoredLine(Object.fromEntries(alone));
    this.#lists = this.#listsIn(fields);
  }

  /** The core names the columns of a text that begins with FROM. */
  select(sql: string, ...more: readonly string[]): string {
    return BEGINS_WITH_FROM.test(sql)
      ? `SELECT ${this.columns(...more)} ${sql.trimStart()}`
      : sql;
  }

  /** @param more the ones that the core needs too */
  columns(...more: readonly string[]): string {
    const shown = this.#line.columns.map(({ name }) => name);

    return [...new Set([...shown, ...more])].join(", ");
  }

  refuseEmptyOrder(column: string): void {
    const canBeEmpty = this.#line.columns.some(
      (one) => one.name === column && one.canBeEmpty,
    );

    if (canBeEmpty) {
      throw new EmptyOrder(column);
    }
  }

  async read(
    found: readonly RowValues[],
    source: Source,
  ): Promise<readonly object[]> {
    const rows = found.map((values) => new Row(values));
    const lists = await this.#itemsOf(rows, source);

    return rows.map((row) => {
      const items = Array.from(lists, ([name, all]) => [
        name,
        all.get(row.text("id")) ?? NO_ITEMS,
      ]);

      return Object.freeze({
        ...this.#line.values(row),
        ...Object.fromEntries(items),
      });
    });
  }

  async #itemsOf(
    rows: readonly Row[],
    source: Source,
  ): Promise<ReadonlyMap<string, ItemsOfThings>> {
    const items = new Map<string, ItemsOfThings>();

    if (this.#lists.size === 0) {
      return items;
    }

    const owners = [...new Set(rows.map((row) => row.text("id")))];

    for (const [name, list] of this.#lists) {
      items.set(name, await list.itemsOf(owners, source));
    }

    return items;
  }

  #listsIn(fields: Fields): ReadonlyMap<string, StoredList> {
    const lists = new Map<string, StoredList>();

    for (const [name, type] of Object.entries(fields)) {
      const item = itemOf(type);

      if (item !== undefined) {
        this.#refuseWithoutIdentifier(name);
        lists.set(name, new StoredList(item, this.thing, name));
      }
    }

    return lists;
  }

  #refuseWithoutIdentifier(list: string): void {
    if (this.thing === "") {
      throw new ListWithoutIdentifier(list);
    }
  }
}

/** What a list holds. Nothing for another field. */
function itemOf(type: FieldType): FieldType | undefined {
  const inner = withoutOptions(type);

  return !isClass(inner) && inner.form.kind === "list"
    ? inner.form.item
    : undefined;
}

/** A mistake of the project. */
class ListWithoutIdentifier extends Error {
  constructor(list: string) {
    super(
      `A view that shows the list "${list}" finds its lines by its id. Add id: orderId (D1).`,
    );
  }
}
