import assert from "node:assert/strict";
import { test } from "node:test";
import { requestId } from "../../src/observability/request-id.ts";

const NEW = /^[0-9a-f]{32}$/;

for (const received of ["a", "demo-1", "A.b_c-9", "x".repeat(64)]) {
  test(`keeps the identifier ${received}`, () => {
    assert.equal(requestId(received), received);
  });
}

const REFUSED = ["", "x".repeat(65), "a b", "a\n", "é", '"', "a/b"];

for (const received of REFUSED) {
  test(`replaces the identifier ${JSON.stringify(received)}`, () => {
    assert.match(requestId(received), NEW);
  });
}

test("a new identifier is never the same", () => {
  assert.notEqual(requestId(""), requestId(""));
});
