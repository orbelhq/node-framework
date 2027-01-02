import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boolean,
  Decimal,
  decimal,
  example,
  integer,
  list,
  oneOf,
  optional,
  text,
  time,
} from "../../src/domain/index.ts";
import { Money } from "./invoices/invoice.ts";

const PRICE = new Money({ amount: 1, currency: "EUR" });
const NOW = Temporal.Instant.from("2030-01-07T12:00:00Z");
const LARGEST = Number.MAX_SAFE_INTEGER;

/** What a field accepts, then the nearest that it refuses. */
const FIELDS = [
  ["text()", text(), ["", "a".repeat(10_000)], ["a".repeat(10_001), 1]],
  ["text(1, 2)", text(1, 2), ["a", "ab", "👋👋"], ["", "abc"]],
  ["integer()", integer(), [LARGEST, -LARGEST], [LARGEST + 1, 0.5, "1"]],
  ["integer(1, 3)", integer(1, 3), [1, 3], [0, 4]],
  ["boolean()", boolean(), [true, false], [1, "true", null]],
  ["decimal()", decimal(), [new Decimal("0.5")], [0.5, "0.5"]],
  ["time()", time(), [NOW], [new Date(), NOW.toString()]],
  ["oneOf", oneOf(["placed", "shipped"]), ["placed"], ["lost", null]],
  ["oneOf with numbers", oneOf([30, LARGEST]), [30, LARGEST], [45, "30", null]],
  ["optional", optional(text(1)), [null, "a"], [undefined, ""]],
  ["optional with a start", optional(text(1), "a"), ["b"], [null, ""]],
  ["example", example(integer(1, 3), 2), [1, 3], [4, null]],
  [
    "list()",
    list(integer()),
    [[], new Array(1_000).fill(1)],
    [[1, "1"], "1", new Array(3)],
  ],
  ["long list()", list(integer()), [[1]], [new Array(1_001).fill(1)]],
  ["list(…, 1, 2)", list(Money, 1, 2), [[PRICE]], [[], [{ ...PRICE }]]],
] as const;

for (const [name, field, accepted, refused] of FIELDS) {
  test(`${name} accepts what it describes`, () => {
    assert.ok(accepted.every((value) => field.accepts(value)));
  });

  test(`${name} refuses the rest`, () => {
    assert.ok(refused.every((value) => !field.accepts(value)));
  });
}

test("refuses limits that accept nothing", () => {
  assert.throws(() => text(2, 1), {
    message:
      "text(2, 1) accepts nothing. Write the smallest first, in whole numbers.",
  });
  assert.throws(() => integer(1.5, 2), RangeError);
  assert.throws(() => list(text(), 3, 2), RangeError);
});

test("refuses a choice between numbers that are not exact", () => {
  const message =
    "oneOf(…) has a number that is not whole, or that is too large.";
  assert.throws(() => oneOf([1, 1.5]), { message });
  assert.throws(() => oneOf([1, LARGEST + 1]), { message });
});

test("refuses an example or a start that the field itself refuses", () => {
  assert.throws(() => example(text(1, 2), "abc"), {
    message: "example(…) gives a value that its own field refuses.",
  });
  assert.throws(() => optional(integer(1, 3), 4), {
    message: "optional(…) gives a value that its own field refuses.",
  });
});
