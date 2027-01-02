import { EmptyOrder, type OrderByClause } from "./order-by-clause.ts";
import type { RowValues } from "./row.ts";
import { Statement } from "./statement.ts";

type Followed = string | bigint | boolean;

const WHOLE_NUMBER = /^-?\d{1,19}$/;
const DATABASE_BITS = 64;

/** The last line that the caller received. */
export class PageCursor {
  readonly value: Followed;
  readonly id: string;
  readonly #order: string;

  private constructor(order: string, value: Followed, id: string) {
    this.#order = order;
    this.value = value;
    this.id = id;
  }

  static at(last: RowValues, order: OrderByClause): PageCursor {
    const value = last[order.column];

    if (!isFollowed(value)) {
      throw new EmptyOrder(order.column);
    }

    return new PageCursor(order.name, value, String(last.id));
  }

  static read(text: string, order: OrderByClause): PageCursor {
    const [name, written, id, ...others] = partsOf(text);
    const value = followedIn(written);

    if (
      name !== order.name ||
      value === undefined ||
      !isStorable(id) ||
      others.length > 0
    ) {
      throw new InvalidCursor();
    }

    return new PageCursor(name, value, id);
  }

  comparison({ column, side }: OrderByClause): Statement {
    return new Statement(`(${column}, id) ${side} (?, ?)`, [
      this.value,
      this.id,
    ]);
  }

  /** JSON has no number that is exact above 2^53. */
  toString(): string {
    const value =
      typeof this.value === "bigint"
        ? { integer: String(this.value) }
        : this.value;
    const json = JSON.stringify([this.#order, value, this.id]);

    return Buffer.from(json).toString("base64url");
  }
}

/** The caller changed the cursor, or sent the one of another list. */
export class InvalidCursor extends Error {
  constructor() {
    super("This cursor does not come from this list.");
  }
}

function partsOf(text: string): readonly unknown[] {
  try {
    const parts: unknown = JSON.parse(
      Buffer.from(text, "base64url").toString(),
    );

    return Array.isArray(parts) ? parts : [];
  } catch {
    return [];
  }
}

function isFollowed(value: unknown): value is Followed {
  return ["string", "bigint", "boolean"].includes(typeof value);
}

function followedIn(written: unknown): Followed | undefined {
  if (typeof written === "boolean" || isStorable(written)) {
    return written;
  }

  if (typeof written !== "object" || written === null) {
    return undefined;
  }

  const digits = "integer" in written ? written.integer : undefined;

  return typeof digits === "string" && WHOLE_NUMBER.test(digits)
    ? storable(BigInt(digits))
    : undefined;
}

function storable(number: bigint): bigint | undefined {
  return BigInt.asIntN(DATABASE_BITS, number) === number ? number : undefined;
}

/** The core never writes another text, and no database takes it. */
function isStorable(text: unknown): text is string {
  return (
    typeof text === "string" && text.isWellFormed() && !text.includes("\0")
  );
}
