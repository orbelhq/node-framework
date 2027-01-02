import type { Page } from "../application/page.ts";
import type { PageRequest } from "../application/page-request.ts";
import type { View } from "../application/view.ts";
import type { Fields, ValuesOf } from "../domain/field-type.ts";
import { DatabaseError } from "./database-error.ts";
import type { Engine } from "./engine.ts";
import type { FixedSql } from "./fixed-sql.ts";
import { OrderedList } from "./ordered-list.ts";
import { InvalidCursor, PageCursor } from "./page-cursor.ts";
import type { RowValues } from "./row.ts";
import type { Source } from "./source.ts";
import type { ViewBuilder } from "./view-builder.ts";

/** One page of a list, after the last line that the caller received. */
export class PageReader {
  readonly #page: PageRequest;
  readonly #views: ViewBuilder;
  readonly #source: Source;
  readonly #engine: Engine;

  constructor(
    page: PageRequest,
    views: ViewBuilder,
    source: Source,
    engine: Engine,
  ) {
    this.#page = page;
    this.#views = views;
    this.#source = source;
    this.#engine = engine;
  }

  /** The text can end with one column to sort by. */
  async of<Shape extends Fields, const Sql extends string>(
    view: View<Shape>,
    sql: FixedSql<Sql>,
    ...values: readonly unknown[]
  ): Promise<Page<ValuesOf<Shape>>> {
    const list = new OrderedList(this.#views.of(view), sql, values);
    const rows = await this.#rowsOf(list);
    const shown = rows.slice(0, this.#page.limit);
    const last = rows.length > shown.length ? shown.at(-1) : undefined;

    if (last === undefined) {
      await this.#refuseLostLines(list);
    }

    return {
      items: await this.#views.build(view, shown),
      nextCursor:
        last === undefined ? null : PageCursor.at(last, list.order).toString(),
    };
  }

  async #rowsOf(list: OrderedList): Promise<readonly RowValues[]> {
    const { limit, cursor } = this.#page;
    const last =
      cursor === "" ? undefined : PageCursor.read(cursor, list.order);
    const after = last && this.#engine.after(list.order, last);

    try {
      // One line more than the page says whether another one follows.
      const rows = await this.#source.rows(list.lines(limit + 1, after));
      list.refuseEmptyOrderIn(rows);

      return rows;
    } catch (error) {
      throw last !== undefined && isWrongValue(error)
        ? new InvalidCursor()
        : error;
    }
  }

  /** No line comes after an empty value, so its line would never be shown. */
  async #refuseLostLines(list: OrderedList): Promise<void> {
    if (this.#page.cursor !== "" && list.order.column !== "id") {
      list.refuseEmptyOrderIn(
        await this.#source.rows(list.lineWithEmptyOrder()),
      );
    }
  }
}

function isWrongValue(error: unknown): boolean {
  return error instanceof DatabaseError && error.failure === "wrong value";
}
