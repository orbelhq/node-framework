import assert from "node:assert/strict";
import { test } from "node:test";
import { mySqlRefusal } from "../../src/persistence/mysql-errors.ts";

test("a text that the letters of a column cannot write is a wrong value", () => {
  const { failure } = mySqlRefusal({ errno: 3_988, message: "" });

  assert.equal(failure, "wrong value");
});
