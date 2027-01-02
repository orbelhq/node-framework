const ORDER = /\bORDER\s+BY\b/i;
const ONE_COLUMN =
  /^(?<source>.*)\bORDER\s+BY\s+(?<column>\w+)(?:\s+(?<way>ASC|DESC))?\s*$/is;

/** Where a list is read, and the one column that it follows (H5). */
export class OrderByClause {
  /** The text without its order. */
  readonly source: string;
  readonly column: string;
  readonly #isUp: boolean;

  /** Without an order, the last created comes first: an identifier follows the time. */
  constructor(sql: string) {
    if (!ORDER.test(sql)) {
      this.source = sql;
      this.column = "id";
      this.#isUp = false;

      return;
    }

    const { source, column, way = "ASC" } = ONE_COLUMN.exec(sql)?.groups ?? {};

    if (source === undefined || column === undefined) {
      throw new WrongOrder(sql);
    }

    this.source = source;
    this.column = column;
    this.#isUp = way.toUpperCase() === "ASC";
  }

  get sql(): string {
    const way = this.#isUp ? "ASC" : "DESC";

    return this.column === "id"
      ? `id ${way}`
      : `${this.column} ${way}, id ${way}`;
  }

  /** Where the next lines are. */
  get side(): ">" | "<" {
    return this.#isUp ? ">" : "<";
  }

  /** As a caller writes it: `-placed_at`. */
  get name(): string {
    return `${this.#isUp ? "" : "-"}${this.column}`;
  }
}

class WrongOrder extends Error {
  constructor(sql: string) {
    super(
      `"${sql}": a page follows one column of its SELECT, such as ORDER BY due_on or ORDER BY due_on DESC (H5).`,
    );
  }
}

/** The databases do not put an empty value at the same place. */
export class EmptyOrder extends Error {
  constructor(column: string) {
    super(
      `A page follows ${column}, which can be empty or is not a simple value (H5).`,
    );
  }
}
