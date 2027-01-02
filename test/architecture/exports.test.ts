import assert from "node:assert/strict";
import { test } from "node:test";

test("the domain of a project receives this list, and nothing else", async () => {
  const domain = await import("@orbelhq/node-framework/domain");

  assert.deepEqual(Object.keys(domain), [
    "AggregateRoot",
    "Conflict",
    "Decimal",
    "Entity",
    "Invalid",
    "Missing",
    "ValueObject",
    "boolean",
    "decimal",
    "identifier",
    "integer",
    "list",
    "oneOf",
    "optional",
    "text",
    "time",
  ]);
});

test("a file that is not public is closed to a project", async () => {
  const closed = "@orbelhq/node-framework/src/domain/field.ts";

  await assert.rejects(import(closed), {
    code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
  });
});
