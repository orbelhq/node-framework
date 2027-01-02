import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAccept } from "../../src/http/accept.ts";
import { Problem } from "../../src/http/problem.ts";

const ACCEPTED = [
  "",
  " ",
  "*/*",
  "application/*",
  "Application/JSON",
  "application/json; charset=utf-8",
  "text/html, application/json;q=0.1",
  "application/json, */*;q=0",
];

const REFUSED = [
  "text/html",
  "text/html,",
  ",",
  "application/json;q=0",
  "application/json;q=0, */*",
  "application/json;q=no",
  "application/xml, text/*",
];

for (const header of ACCEPTED) {
  test(`accepts ${JSON.stringify(header)}`, () => {
    assert.doesNotThrow(() => checkAccept(header));
  });
}

for (const header of REFUSED) {
  test(`refuses ${JSON.stringify(header)}`, () => {
    assert.throws(
      () => checkAccept(header),
      new Problem(
        406,
        "not_acceptable",
        "The API answers in application/json.",
      ),
    );
  });
}
