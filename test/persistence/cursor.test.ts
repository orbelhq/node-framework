import assert from "node:assert/strict";
import { test } from "node:test";
import { OrderByClause } from "../../src/persistence/order-by-clause.ts";
import {
  InvalidCursor,
  PageCursor,
} from "../../src/persistence/page-cursor.ts";

const order = new OrderByClause("FROM orders ORDER BY total DESC");

function encoded(parts: unknown): string {
  return Buffer.from(JSON.stringify(parts)).toString("base64url");
}

test("reads the cursor that it wrote", () => {
  for (const last of ["é", true, 2n ** 62n, -5n]) {
    const line = { id: "a", total: last };
    const text = PageCursor.at(line, order).toString();
    const { value, id } = PageCursor.read(text, order);

    assert.deepEqual([value, id], [last, "a"]);
  }
});

test("refuses to follow what is not exact", () => {
  assert.throws(() => PageCursor.at({ id: "a", total: 1.5 }, order), {
    message:
      "A page follows total, which can be empty or is not a simple value (H5).",
  });
});

const WRONG: Readonly<Record<string, string>> = {
  "a text that is not JSON": "abc",
  "an object": encoded({}),
  "the one of another list": encoded(["total", "b", "a"]),
  "a part too many": encoded(["-total", "b", "a", "c"]),
  "a number that is not exact": encoded(["-total", 1.5, "a"]),
  "an empty value": encoded(["-total", null, "a"]),
  "another object": encoded(["-total", { integer: 5 }, "a"]),
  "an object without a number": encoded(["-total", {}, "a"]),
  "a number that no database holds": encoded([
    "-total",
    { integer: "9223372036854775808" },
    "a",
  ]),
  "an identifier that is a number": encoded(["-total", "b", 1]),
  "a text that a database would cut": encoded(["-total", "b\0", "a"]),
};

for (const [name, text] of Object.entries(WRONG)) {
  test(`refuses ${name}`, () => {
    assert.throws(() => PageCursor.read(text, order), InvalidCursor);
  });
}

const ONE_COLUMN =
  "a page follows one column of its SELECT, such as ORDER BY due_on or ORDER BY due_on DESC (H5).";

test("refuses an order of several columns", () => {
  for (const sql of [
    "FROM orders ORDER BY due_on, id",
    "FROM orders ORDER BY orders.due_on",
    "FROM orders ORDER BY due_on LIMIT 3",
  ]) {
    assert.throws(() => new OrderByClause(sql), {
      message: `"${sql}": ${ONE_COLUMN}`,
    });
  }
});
