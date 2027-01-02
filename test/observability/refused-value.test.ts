import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { get, validateHeaderName } from "node:http";
import { test } from "node:test";
import { MIMEType } from "node:util";
import { withoutRefusedValue } from "../../src/observability/refused-value.ts";

const REFUSED = /hunter2/;
const REDACTED = /\[redacted\]/;

/** Each one is thrown by Node.js, which quotes the value that it refuses. */
const REFUSALS = [
  ["JSON", (): unknown => JSON.parse("hunter2")],
  ["JSON on two lines", (): unknown => JSON.parse("x\nhunter2")],
  ["a whole number", (): unknown => BigInt("hunter2")],
  [
    "a text read as an object",
    (): unknown => Reflect.apply(hasName, null, ["hunter2"]),
  ],
  [
    "a text written as an object",
    (): unknown => Reflect.apply(rename, null, ["hunter2"]),
  ],
  [
    "a character of a text",
    (): unknown => Reflect.apply(change, null, ["hunter2"]),
  ],
  ["an entry", (): unknown => Reflect.construct(Map, [["hunter2"]])],
  [
    "a prototype",
    (): unknown => Reflect.apply(Object.create, null, ["hunter2"]),
  ],
  ["a pattern", (): unknown => Reflect.construct(RegExp, ["hunter2("])],
  ["a header", (): unknown => new Headers({ authorization: "hunter2\n x" })],
  ["the name of a header", (): unknown => new Headers({ "hunter2 x": "a" })],
  [
    "the name of a header to send",
    (): unknown => validateHeaderName("hunter2 x"),
  ],
  ["a method", (): unknown => new Request("http://a", { method: "hunter2 x" })],
  [
    "a URL with a password",
    (): unknown => new Request("http://ada:hunter2@a/"),
  ],
  ["a URL to call", (): unknown => new Request("undefined/v1?api_key=hunter2")],
  [
    "a currency",
    (): unknown =>
      new Intl.NumberFormat("en", { style: "currency", currency: "hunter2" }),
  ],
  [
    "the style of a date",
    (): unknown =>
      Reflect.apply(new Date().toLocaleString, new Date(), [
        "en",
        { month: "hunter2" },
      ]),
  ],
  [
    "a time zone",
    (): unknown => new Intl.DateTimeFormat("en", { timeZone: "hunter2" }),
  ],
  [
    "a calendar",
    (): unknown => new Intl.DateTimeFormat("en", { calendar: "hunter2!" }),
  ],
  ["a unit", (): unknown => Reflect.apply(formatTime, null, ["hunter2"])],
  [
    "an encoding",
    (): unknown => Reflect.apply(Buffer.from, null, ["a", "hunter2"]),
  ],
  ["an encoding to read", (): unknown => new TextDecoder("hunter2")],
  ["a type of file", (): unknown => new MIMEType("hunter2")],
  ["a function", (): unknown => structuredClone(() => "hunter2")],
  [
    "an order of a list",
    (): unknown => Reflect.apply([].sort, [], ["hunter2"]),
  ],
  [
    "a description of a field",
    (): unknown => Object.defineProperty({}, "a", JSON.parse('"hunter2"')),
  ],
  [
    "a field of a closed object",
    (): unknown => Object.assign(Object.freeze({}), { hunter2: 1 }),
  ],
  [
    "a mode",
    (): unknown =>
      Reflect.construct(Request, ["http://a", { mode: "hunter2" }]),
  ],
  ["a protocol", (): unknown => get("hunter2://a")],
  [
    "a number that looks useful",
    (): unknown => BigInt("undefined or null to object hunter2"),
  ],
  [
    "a function to call",
    (): unknown => Reflect.apply([1].map, [1], [JSON.parse('"hunter2"')]),
  ],
  ["a path", (): unknown => readFileSync("hunter2\0")],
] as const;

function hasName(value: object): boolean {
  return "name" in value;
}

function rename(value: { name: string }): void {
  value.name = "Ada";
}

function change(names: string[]): void {
  names[0] = "Ada";
}

function formatTime(unit: Intl.RelativeTimeFormatUnit): string {
  return new Intl.RelativeTimeFormat("en").format(1, unit);
}

for (const [name, refused] of REFUSALS) {
  test(`hides the value when Node.js refuses ${name}`, () => {
    assert.throws(refused, (error: Error) => {
      const cause = withoutRefusedValue(error.message);
      const repeated = withoutRefusedValue(`Bad: ${error.message}`);

      assert.match(error.message, REFUSED);
      assert.doesNotMatch(cause, REFUSED);
      assert.match(cause, REDACTED);
      assert.doesNotMatch(repeated, REFUSED);

      return true;
    });
  });
}

test("hides the value when Node.js refuses the format of a key", async () => {
  const key = Reflect.apply(crypto.subtle.importKey, crypto.subtle, [
    "hunter2",
    new Uint8Array(16),
    "AES-GCM",
    true,
    ["encrypt"],
  ]);

  await assert.rejects(key, ({ message }: Error) => {
    assert.match(message, REFUSED);
    assert.doesNotMatch(withoutRefusedValue(message), REFUSED);

    return true;
  });
});

const USEFUL = [
  "Cannot read properties of undefined (reading 'id')",
  "Cannot convert undefined or null to object",
  "Cannot convert a BigInt value to a number",
  "Cannot convert object to primitive value",
  "Cannot convert a Symbol value to a number",
  "Price 5 out of range for order 12",
  "orders is not iterable",
  "The order must have a line",
];

for (const message of USEFUL) {
  test(`keeps ${message}`, () => {
    assert.equal(withoutRefusedValue(message), message);
  });
}
