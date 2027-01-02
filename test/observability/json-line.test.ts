import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonLine } from "../../src/observability/json-line.ts";
import { readLine } from "./lines.ts";

function lineOf(fields: object): string {
  return jsonLine(Object.entries(fields));
}

test("writes flat JSON on one line", () => {
  const fields = [
    ["text", "Zoé /a"],
    ["number", 12],
    ["duration_ms", 12.4],
    ["done", true],
    ["parcel.id", "u-1"],
    ["nothing", null],
  ] as const;

  assert.equal(
    jsonLine(fields),
    '{"text":"Zoé /a","number":12,"duration_ms":12.4,"done":true,"parcel.id":"u-1","nothing":null}\n',
  );
});

test("never writes an object", () => {
  const fields = {
    key: new Map([["a", "s3cr3t"]]),
    body: { password: "s3cr3t" },
    list: ["s3cr3t"],
    read: (): string => "s3cr3t",
  };

  assert.deepEqual(
    new Set(Object.values(readLine(lineOf(fields)))),
    new Set(["[redacted]"]),
  );
});

const TRAPS = [
  ["a second line", '/a\n{"level":"error"}'],
  ["another field", '","level":"error'],
  ["another separator of lines", "/a\u2028b"],
  ["half a character", "/a\ud83d"],
  ["a null byte", "/a\0b"],
] as const;

for (const [name, trap] of TRAPS) {
  test(`keeps ${name} in one value`, () => {
    const line = lineOf({ path: trap, level: "info" });

    assert.equal(line.indexOf("\n"), line.length - 1);
    assert.deepEqual(readLine(line), { path: trap, level: "info" });
  });
}

test("writes a number that JSON does not have", () => {
  const fields = { a: Number.POSITIVE_INFINITY, b: Number.NaN };

  assert.equal(lineOf(fields), '{"a":"Infinity","b":"NaN"}\n');
});

test("keeps a value of 1 KiB, and cuts a longer one", () => {
  const longest = "x".repeat(1_024);

  assert.deepEqual(readLine(lineOf({ a: longest })), { a: longest });
  assert.deepEqual(readLine(lineOf({ a: `${longest}x` })), {
    a: longest,
    truncated: true,
  });
});

const LONG_VALUES = [
  ["two bytes", "é", 512],
  ["four bytes", "😀", 256],
  ["six bytes in JSON", "\u0001", 170],
] as const;

for (const [name, character, kept] of LONG_VALUES) {
  test(`cuts a value between its characters of ${name}`, () => {
    assert.deepEqual(readLine(lineOf({ a: character.repeat(20_000) })), {
      a: character.repeat(kept),
      truncated: true,
    });
  });
}

/** Three values of 1 KiB, then one that ends the line. */
function lineWithLast(size: number): string {
  const long = "x".repeat(1_024);

  return lineOf({ a: long, b: long, c: long, d: "x".repeat(size) });
}

test("fills a line to 4 KiB, and leaves out the field that passes it", () => {
  const spaceOfTheFields = '{"a":"","b":"","c":"","d":""}\n'.length;
  const last =
    4_096 - spaceOfTheFields - 3 * 1_024 - ',"truncated":true'.length;

  const full = lineWithLast(last);
  const cut = lineWithLast(last + 1);

  assert.equal(readLine(full).truncated, undefined);
  assert.equal(Object.hasOwn(readLine(cut), "d"), false);
  assert.equal(readLine(cut).truncated, true);
});

test("keeps the first fields when the next ones do not fit", () => {
  const long = Array.from("abcdef", (name) => [name, '"\n'.repeat(2_000)]);
  const line = lineOf({ level: "info", ...Object.fromEntries(long) });

  assert.ok(Buffer.byteLength(line) <= 4_096);
  assert.equal(readLine(line).level, "info");
});

test("never lets a field say that the line is whole", () => {
  const line = lineOf({ truncated: false, a: "x".repeat(2_000) });

  assert.equal(line.split('"truncated"').length, 2);
  assert.equal(readLine(line).truncated, true);
});

test("says that a line is cut when a field says it", () => {
  assert.equal(lineOf({ truncated: true }), '{"truncated":true}\n');
  assert.equal(lineOf({ truncated: false, a: 1 }), '{"a":1}\n');
});
