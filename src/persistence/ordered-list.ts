import { EmptyOrder, OrderByClause } from "./order-by-clause.ts";
import { Row, type RowValues } from "./row.ts";
import { Statement } from "./statement.ts";
import type { StoredView } from "./stored-view.ts";

/** The text of a list that is read page by page. */
export class OrderedList {
  readonly order: OrderByClause;
  readonly #columns: string;
  /** The conditions of the project stay inside: an OR does not go around the page. */
  readonly #lines: string;
  readonly #values: readonly unknown[];

  constructor(view: StoredView, sql: string, values: readonly unknown[]) {
    this.order = new OrderByClause(sql);
    const { source, column } = this.order;
    view.refuseEmptyOrder(column);
    this.#columns = view.columns("id", column);
    this.#lines = `(${view.select(source, "id", column)}\n) page_lines`;
    this.#values = values;
  }

  /** @param after nothing for the first page */
  lines(count: number, after?: Statement): Statement {
    const where = after === undefined ? "" : `WHERE ${after.sql} `;

    return new Statement(
      `SELECT ${this.#columns} FROM ${this.#lines} ${where}ORDER BY ${this.order.sql} LIMIT ?`,
      [...this.#values, ...(after?.values ?? []), count],
    );
  }

  lineWithEmptyOrder(): Statement {
    const { column } = this.order;

    return new Statement(
      `SELECT ${column} FROM ${this.#lines} WHERE ${column} IS NULL LIMIT 1`,
      this.#values,
    );
  }

  refuseEmptyOrderIn(rows: readonly RowValues[]): void {
    const { column } = this.order;

    if (rows.some((row) => new Row(row).isEmpty(column))) {
      throw new EmptyOrder(column);
    }
  }
}
