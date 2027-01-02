import assert from "node:assert/strict";
import { test } from "node:test";
import type { FixedSql } from "../../src/persistence/fixed-sql.ts";
import type { PageReader } from "../../src/persistence/page-reader.ts";
import type { Reads } from "../../src/persistence/reads.ts";

type IsNever<Type> = [Type] extends [never] ? true : false;

/** The compiler makes the check: another answer stops it. */
function answers<const Expected extends readonly boolean[]>(
  expected: Expected,
): Expected {
  return expected;
}

test("refuses a text that is not written whole in the code", () => {
  const refused: readonly [
    IsNever<FixedSql<string>>,
    IsNever<FixedSql<`FROM orders WHERE id = ${string}`>>,
  ] = answers([true, true]);

  assert.equal(refused.length, 2);
});

test("accepts a text, and a choice between several", () => {
  const sort: FixedSql<"ORDER BY a"> | FixedSql<"ORDER BY b"> = "ORDER BY b";

  assert.equal(sort, "ORDER BY b");
});

test("holds for each way to read", () => {
  const refused: readonly [
    IsNever<Parameters<Reads["get"]>[1]>,
    IsNever<Parameters<Reads["list"]>[1]>,
    IsNever<Parameters<Reads["ids"]>[1]>,
    IsNever<Parameters<Reads["rows"]>[0]>,
    IsNever<Parameters<PageReader["of"]>[1]>,
  ] = answers([true, true, true, true, true]);

  assert.equal(refused.length, 5);
});
