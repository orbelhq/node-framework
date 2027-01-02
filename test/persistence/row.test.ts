import assert from "node:assert/strict";
import { test } from "node:test";
import { Row } from "../../src/persistence/row.ts";

const row = new Row({
  number: 12n,
  large: 2n ** 60n,
  half: 1.5,
  text: "12",
  no: 0n,
  yes: 1n,
  empty: null,
  day: "2027-01-02",
  postgresql: "2027-01-02 03:04:05.6+00",
  impossible: "2027-02-31",
  now: "now",
});

test("reads each kind of value", () => {
  assert.equal(row.integer("number"), 12);
  assert.equal(row.decimal("number").value, "0.000012");
  assert.equal(row.text("text"), "12");
  assert.deepEqual([row.boolean("no"), row.boolean("yes")], [false, true]);
  assert.deepEqual([row.isEmpty("empty"), row.isEmpty("no")], [true, false]);
  assert.equal(String(row.time("day")), "2027-01-02T00:00:00Z");
  assert.equal(String(row.time("postgresql")), "2027-01-02T03:04:05.6Z");
});

const REFUSED: Readonly<Record<string, readonly [() => unknown, string]>> = {
  "a text that is a number": [() => row.text("number"), "text"],
  "an empty text": [() => row.text("empty"), "text"],
  "a number that is a text": [() => row.integer("text"), "whole number"],
  "a number that is not whole": [() => row.integer("half"), "whole number"],
  "a number that is too large": [() => row.integer("large"), "can hold"],
  "a decimal that is not whole": [() => row.decimal("half"), "whole number"],
  "a boolean above 1": [() => row.boolean("number"), "true or false"],
  "a day that does not exist": [() => row.time("impossible"), "a time"],
  "a time that is a word": [() => row.time("now"), "a time"],
  "a column that was not read": [() => row.text("other"), "was not read"],
};

for (const [name, [read, sentence]] of Object.entries(REFUSED)) {
  test(`refuses ${name}`, () => {
    assert.throws(read, new RegExp(`The column \\w+ .*${sentence}`));
  });
}
