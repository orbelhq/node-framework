import assert from "node:assert/strict";
import { test } from "node:test";
import { Statement } from "../../src/persistence/statement.ts";

const WRONG_COUNT = /one value for each \?/;

type Written = readonly [
  sql: string,
  given: readonly unknown[],
  text: string,
  values: readonly unknown[],
];

const WRITTEN: Readonly<Record<string, Written>> = {
  "keeps a part that has its value": [
    "a = ? [AND b = ?]",
    [1, 2],
    "a = ? AND b = ?",
    [1n, 2n],
  ],
  "takes away a part whose value is null": [
    "a = ? [AND b = ?] c",
    [1, null],
    "a = ?  c",
    [1n],
  ],
  "gives one place to each value of a list": [
    "id IN (?)",
    [["a", "b"]],
    "id IN (?, ?)",
    ["a", "b"],
  ],
  "finds nothing in an empty list": ["id IN (?)", [[]], "id IN (NULL)", []],
  "takes a list in a part": [
    "[AND id NOT IN (?)]",
    [["a"]],
    "AND id NOT IN (?)",
    ["a"],
  ],
  "leaves a text, a name and a comment": [
    "'it''s ?' \"a?\" -- ?\n/* ? */ ?",
    [1],
    "'it''s ?' \"a?\" -- ?\n/* ? */ ?",
    [1n],
  ],
  "leaves a list of PostgreSQL": ["ARRAY[?]", [1], "ARRAY[?]", [1n]],
};

for (const [name, [sql, given, text, values]] of Object.entries(WRITTEN)) {
  test(name, () => {
    const statement = new Statement(sql, given);

    assert.equal(statement.sql, text);
    assert.deepEqual(statement.values, values);
  });
}

test("numbers the places for PostgreSQL", () => {
  const statement = new Statement("a = ? AND b ?? '?' AND c = ?", [1, 2]);

  assert.equal(statement.withNumberedPlaces(), "a = $1 AND b ? '?' AND c = $2");
});

test("refuses more or fewer values than places", () => {
  assert.throws(() => new Statement("a = ?"), WRONG_COUNT);
  assert.throws(() => new Statement("a = ?", [1, 2]), WRONG_COUNT);
});

const REFUSED: Readonly<
  Record<string, readonly [string, readonly unknown[], RegExp]>
> = {
  "an empty list that would find nothing": [
    "id NOT IN (?)",
    [[]],
    /NOT IN has an empty list/,
  ],
  "an empty list in a part": [
    "[AND id NOT IN (?)]",
    [[]],
    /NOT IN has an empty list/,
  ],
  "a list that holds null": ["id IN (?)", [["a", null]], /holds null/],
  "a part with two places": ["[AND a = ? OR b = ?]", [1, 2], /holds one \?/],
  "a part without a place": ["[AND a = 1]", [], /holds one \?/],
};

for (const [name, [sql, given, sentence]] of Object.entries(REFUSED)) {
  test(`refuses ${name}`, () => {
    assert.throws(() => new Statement(sql, given), sentence);
  });
}
