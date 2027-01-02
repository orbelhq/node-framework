import assert from "node:assert/strict";
import { test } from "node:test";
import { readQueryString } from "../../src/http/query-string.ts";

for (const [query, expected] of [
  ["", []],
  ["&&", []],
  [
    "a=1&b=2",
    [
      ["a", "1"],
      ["b", "2"],
    ],
  ],
  ["a", [["a", ""]]],
  ["a=b=c", [["a", "b=c"]]],
  ["a+b=c+d%2B", [["a b", "c d+"]]],
  ["%C3%A9=%F0%9F%98%80", [["é", "😀"]]],
  [
    "a=100%&b=%zz",
    [
      ["a", "100%"],
      ["b", "%zz"],
    ],
  ],
  ["a=%ff", [["a", "\ud800"]]],
  ["a=1&a=2", [["a", []]]],
  ["a=1&%61=2&a=3", [["a", []]]],
  ["__proto__=1", [["__proto__", "1"]]],
] as const) {
  test(`reads ${JSON.stringify(query)}`, () => {
    assert.deepEqual([...readQueryString(query)], expected);
  });
}
