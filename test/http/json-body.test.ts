import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readJsonObject,
  TooManyValues,
  WrongJson,
} from "../../src/http/json-body.ts";
import {
  JsonNumber,
  type JsonObject,
} from "../../src/validation/json-value.ts";

const MEGABYTE = 2 ** 20;

function read(json: string, maxBytes = MEGABYTE): JsonObject {
  return readJsonObject(new TextEncoder().encode(json), maxBytes);
}

/** In an object, where the only other value is the object itself. */
function zeros(count: number): string {
  return `{"a":[${new Array(count).fill("0").join()}]}`;
}

test("reads each kind of value, with the spaces that JSON allows", () => {
  const body =
    ' {"text" : "é😀" ,\n"whole":-12,\t"yes":true,"no":false,"nothing":null,\r"list":[1 , [] , {}]} ';

  assert.deepEqual(
    read(body),
    new Map<string, unknown>([
      ["text", "é😀"],
      ["whole", -12],
      ["yes", true],
      ["no", false],
      ["nothing", null],
      ["list", [1, [], new Map()]],
    ]),
  );
});

test("keeps the digits that a number of JavaScript would lose", () => {
  const sent = ["1.10", "1e2", "-0.5E+3", "9007199254740993"];

  assert.deepEqual(
    read(`{"a":[${sent}]}`).get("a"),
    sent.map((digits) => new JsonNumber(digits)),
  );
});

test("reads minus zero as zero", () => {
  assert.ok(Object.is(read('{"a":-0}').get("a"), 0));
});

test("reads the escapes of a text", () => {
  const body = String.raw`{"\u0061":"\"\\\/\n\u00e9\ud83d\ude00","b":"\\"}`;

  assert.deepEqual(
    [...read(body)],
    [
      ["a", '"\\/\né😀'],
      ["b", "\\"],
    ],
  );
});

test("keeps a field named like a part of JavaScript", () => {
  const body = read('{"__proto__":1,"constructor":2}');

  assert.deepEqual([...body.keys()], ["__proto__", "constructor"]);
});

for (const [name, body] of Object.entries({
  "what is not JSON": "{a:1}",
  "nothing at all": "",
  "two values": "{} {}",
  "a comma too many": '{"a":1,}',
  "a list": "[1]",
  "a text": '"a"',
  "the same field twice": '{"a":1,"a":1}',
  "the same field twice, deeper": '{"a":[{"b":1,"b":2}]}',
  "the same field written in two ways": String.raw`{"a":1,"\u0061":2}`,
  "half of an emoji": String.raw`{"a":"\ud83d"}`,
  "half of an emoji in a name": String.raw`{"\ude00":1}`,
  "a mark before the text": '\uFEFF{"a":1}',
})) {
  test(`refuses ${name}`, () => {
    assert.throws(() => read(body), WrongJson);
  });
}

test("refuses a body that is not in UTF-8", () => {
  const body = Uint8Array.of(0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d);

  assert.throws(() => readJsonObject(body, MEGABYTE), WrongJson);
});

test("accepts 64 levels, and refuses 65", () => {
  const deep = (levels: number): string =>
    `{"a":${"[".repeat(levels - 1)}${"]".repeat(levels - 1)}}`;

  assert.equal(read(deep(64)).size, 1);
  assert.throws(() => read(deep(65)), WrongJson);
});

test("refuses a body that only opens lists", () => {
  assert.throws(() => read(`{"a":${"[".repeat(MEGABYTE)}`), WrongJson);
});

test("accepts 50,000 values, and refuses more", () => {
  assert.equal(read(zeros(49_998)).size, 1);
  assert.throws(() => read(zeros(49_999)), TooManyValues);
});

test("accepts 50,000 values for each megabyte of a larger body", () => {
  assert.equal(read(zeros(99_998), 2 * MEGABYTE).size, 1);
  assert.throws(() => read(zeros(99_999), 2 * MEGABYTE), TooManyValues);
});

test("counts two values for an empty object", () => {
  const empty = (count: number): string =>
    `{"a":[${new Array(count).fill("{}").join()}]}`;

  assert.equal(read(empty(24_999)).size, 1);
  assert.throws(() => read(empty(25_000)), TooManyValues);
});

test("counts no sign inside a text", () => {
  const text = ',[{"\\'.repeat(60_000);

  assert.equal(read(JSON.stringify({ a: text })).get("a"), text);
});

test("reads a text full of escaped quotes in a time that follows its size", () => {
  const timeOf = (length: number): number => {
    const body = JSON.stringify({ a: '\\"'.repeat(length) });
    const start = performance.now();
    read(body, 16 * MEGABYTE);

    return performance.now() - start;
  };
  timeOf(100_000);

  assert.ok(timeOf(1_600_000) < 100 * Math.max(timeOf(100_000), 1));
});
