import assert from "node:assert/strict";
import { test } from "node:test";
import { pageRequest } from "../../src/application/page-request.ts";

test("accepts 1 to 100 things in a page, and a cursor", () => {
  const accepted = [0, 1, 100, 101].filter((limit) =>
    pageRequest.accepts({ limit, cursor: "" }),
  );

  assert.deepEqual(accepted, [1, 100]);
});

test("refuses what is not a page", () => {
  const refused = [null, "page", { limit: 20 }, { cursor: "" }];

  assert.deepEqual(
    refused.filter((value) => pageRequest.accepts(value)),
    [],
  );
});
