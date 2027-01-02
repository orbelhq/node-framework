import type { TestContext } from "node:test";
import { view } from "../../src/application/view.ts";
import {
  boolean,
  Decimal,
  decimal,
  example,
  identifier,
  integer,
  list,
  oneOf,
  optional,
  text,
  time,
  ValueObject,
} from "../../src/domain/index.ts";
import { ReadSide } from "../../src/persistence/read-side.ts";
import { Reads } from "../../src/persistence/reads.ts";
import type { RowValues } from "../../src/persistence/row.ts";
import type { Source } from "../../src/persistence/source.ts";
import type { Statement } from "../../src/persistence/statement.ts";
import { Transactions } from "../../src/persistence/transactions.ts";
import { execute, type TestDatabase } from "./servers.ts";

const ORDERS = `CREATE TABLE orders (
  id VARCHAR(36) PRIMARY KEY, status VARCHAR(20) NOT NULL, priority INTEGER NOT NULL,
  total BIGINT NOT NULL, is_paid BOOLEAN NOT NULL, placed_at TIMESTAMP(3) NOT NULL,
  email VARCHAR(100), address_city VARCHAR(100), address_street VARCHAR(100),
  address_floor INTEGER)`;
const LINES = `CREATE TABLE order_lines (
  order_id VARCHAR(36) NOT NULL, position INTEGER NOT NULL, product VARCHAR(100) NOT NULL,
  quantity INTEGER NOT NULL)`;

export const orderId = identifier("OrderId");

export class Email extends ValueObject({ value: text(3, 100) }) {}

export class Address extends ValueObject({
  city: text(1, 100),
  street: text(1, 100),
  floor: optional(integer(0, 200)),
}) {}

export class Line extends ValueObject({
  product: text(1, 100),
  quantity: integer(1, 99),
}) {}

export const orderView = view({
  id: orderId,
  status: oneOf(["placed", "shipped"]),
  priority: oneOf([1, 2]),
  total: example(decimal(), new Decimal("12.5")),
  isPaid: boolean(),
  placedAt: time(),
  email: optional(Email),
  address: optional(Address),
  lines: list(Line),
});

/** The reads of a shop, and how many questions they asked. */
export class Shop implements Source {
  readonly reads: Reads;
  readonly transactions: Transactions;
  readonly #side: ReadSide;
  readonly #database: TestDatabase;
  questions = 0;

  private constructor(context: TestContext, database: TestDatabase) {
    const pool = database.pool(context);
    this.#database = database;
    this.transactions = new Transactions(pool);
    this.#side = new ReadSide(pool, this.transactions);
    this.reads = new Reads(this, database.engine);
  }

  static async open(
    context: TestContext,
    database: TestDatabase,
  ): Promise<Shop> {
    await execute(database.engine, ORDERS, LINES);

    return new Shop(context, database);
  }

  rows(statement: Statement): Promise<readonly RowValues[]> {
    this.questions += 1;

    return this.#side.rows(statement);
  }

  change(...statements: readonly string[]): Promise<void> {
    return execute(this.#database.engine, ...statements);
  }

  /** `order 0003`, which has two lines. Half of them have the priority 1. */
  async place(first: number, end: number): Promise<void> {
    const numbers = Array.from({ length: end - first }, (_, at) => first + at);
    const orders = numbers.map(
      (number) =>
        `('${nameOf(number)}', 'placed', ${(number % 2) + 1}, ${number}500000, TRUE, '2027-01-02 03:04:05.678')`,
    );
    const lines = numbers.flatMap((number) => [
      `('${nameOf(number)}', 1, 'second', 2)`,
      `('${nameOf(number)}', 0, 'first', 1)`,
    ]);
    await this.change(
      `INSERT INTO orders (id, status, priority, total, is_paid, placed_at) VALUES ${orders.join(", ")}`,
      `INSERT INTO order_lines (order_id, position, product, quantity) VALUES ${lines.join(", ")}`,
    );
  }
}

export function nameOf(number: number): string {
  return `order ${String(number).padStart(4, "0")}`;
}
