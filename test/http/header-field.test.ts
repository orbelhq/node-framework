import assert from "node:assert/strict";
import { test } from "node:test";
import { Arguments } from "../../src/http/arguments.ts";
import { AddBook, endpointOf } from "../routing/library.ts";

for (const [name, header, headers, shelf] of [
  ["holds", "X-Shelf", { "x-shelf": "new" }, "new"],
  ["writes in UTF-8", "X-Shelf", { "x-shelf": "caf\u00c3\u00a9" }, "café"],
  ["leaves empty", "X-Shelf", { "x-shelf": "" }, null],
  ["does not have, whatever its name", "Constructor", {}, null],
] as const) {
  test(`gives the field that a header ${name}`, () => {
    const endpoint = endpointOf((route) =>
      route.post("/v1/books", new AddBook()).header(header, "shelf"),
    );
    const body = new Map([["title", "Emma"]]);

    assert.deepEqual(
      new Arguments(endpoint).read({ values: [], query: "", body, headers }),
      [{ title: "Emma", shelf }],
    );
  });
}
