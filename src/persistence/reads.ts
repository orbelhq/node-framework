import type { PageRequest } from "../application/page-request.ts";
import type { View } from "../application/view.ts";
import type { Fields, ValuesOf } from "../domain/field-type.ts";
import type { Identifier, IdentifierType } from "../domain/identifier.ts";
import type { Engine } from "./engine.ts";
import type { FixedSql } from "./fixed-sql.ts";
import { NotFound } from "./not-found.ts";
import { PageReader } from "./page-reader.ts";
import { Row } from "./row.ts";
import type { Source } from "./source.ts";
import { Statement } from "./statement.ts";
import { ViewBuilder } from "./view-builder.ts";

/** How many identifiers `ids` promises. One more says that others follow. */
const MOST_IDENTIFIERS = 100_000;

/** Reads the database, and never changes it (D2). */
export class Reads {
  readonly #source: Source;
  readonly #engine: Engine;
  readonly #views: ViewBuilder;

  constructor(source: Source, engine: Engine) {
    this.#source = source;
    this.#engine = engine;
    this.#views = new ViewBuilder(source);
  }

  /**
   * `get(orderView, "FROM orders WHERE id = ?", id)`. The caller receives 404
   * when nothing is found.
   */
  async get<Shape extends Fields, const Sql extends string>(
    view: View<Shape>,
    sql: FixedSql<Sql>,
    ...values: readonly unknown[]
  ): Promise<ValuesOf<Shape>> {
    const [found] = await this.#list(view, sql, values);

    if (found === undefined) {
      throw new NotFound(this.#views.of(view).thing);
    }

    return found;
  }

  /** For a list that is always short. Use `page` for the others. */
  list<Shape extends Fields, const Sql extends string>(
    view: View<Shape>,
    sql: FixedSql<Sql>,
    ...values: readonly unknown[]
  ): Promise<readonly ValuesOf<Shape>[]> {
    return this.#list(view, sql, values);
  }

  /** `page(input.page).of(orderView, "FROM orders ORDER BY placed_at")`. */
  page(page: PageRequest): PageReader {
    return new PageReader(page, this.#views, this.#source, this.#engine);
  }

  /** For `each`, the oldest first: `ids(orderId, "SELECT id FROM orders")`. */
  async ids<Name extends string, const Sql extends string>(
    type: IdentifierType<Name>,
    sql: FixedSql<Sql>,
    ...values: readonly unknown[]
  ): Promise<readonly Identifier<Name>[]> {
    const rows = await this.#rows(
      `SELECT id FROM (${sql}\n) things ORDER BY id LIMIT ${MOST_IDENTIFIERS + 1}`,
      values,
    );

    return rows.map((row) => type.of(row.text("id")));
  }

  /** For what is not a view, such as a sum. */
  rows<const Sql extends string>(
    sql: FixedSql<Sql>,
    ...values: readonly unknown[]
  ): Promise<readonly Row[]> {
    return this.#rows(sql, values);
  }

  async #list<Shape extends Fields>(
    view: View<Shape>,
    sql: string,
    values: readonly unknown[],
  ): Promise<readonly ValuesOf<Shape>[]> {
    const text = this.#views.of(view).select(sql);

    return this.#views.read(view, new Statement(text, values));
  }

  async #rows(
    sql: string,
    values: readonly unknown[],
  ): Promise<readonly Row[]> {
    const found = await this.#source.rows(new Statement(sql, values));

    return found.map((one) => new Row(one));
  }
}
