import assert from "node:assert/strict";
import { test } from "node:test";
import { FieldPath } from "../../src/validation/faults.ts";
import {
  choiceReader,
  fromText,
  integerReader,
  type ReadValue,
  readBoolean,
  readTime,
  textReader,
} from "../../src/validation/value.ts";

const SAFE = { min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER };

function read(reader: ReadValue, sent: string | number): unknown {
  const path = FieldPath.root().in("field");
  const value = reader(sent, path);

  return path.isRefused ? path.faults[0]?.code : value;
}

for (const [sent, expected] of Object.entries({
  "2027-01-05T09:00:00Z": "2027-01-05T09:00:00Z",
  "2027-01-05T09:00:00-01:30": "2027-01-05T10:30:00Z",
  "2027-01-05T09:00:00.1Z": "2027-01-05T09:00:00.1Z",
  "2027-01-05T09:00:00.123456789Z": "2027-01-05T09:00:00.123456Z",
  [`2027-01-05T09:00:00.${"9".repeat(20)}Z`]: "2027-01-05T09:00:00.999999Z",
  "2028-02-29T00:00:00Z": "2028-02-29T00:00:00Z",
  "0001-01-01T00:00:00Z": "0001-01-01T00:00:00Z",
  "9999-12-31T23:59:59Z": "9999-12-31T23:59:59Z",
})) {
  test(`reads the time ${sent}`, () => {
    assert.equal(String(read(readTime, sent)), expected);
  });
}

for (const sent of [
  "2027-01-05T09:00:00",
  "2027-01-05T09:00:00.Z",
  "2027-01-05T09:00:00123Z",
  "2027-02-29T09:00:00Z",
  "2027-13-01T09:00:00Z",
  "2027-00-10T09:00:00Z",
  "2027-01-00T09:00:00Z",
  "2027-01-05T24:00:00Z",
  "2027-01-05T09:00:60Z",
  "2027-01-05 09:00:00Z",
  "2027-01-05T09:00:00Z\n",
  "2027-01-05T09:00:00+24:00",
  "0000-01-01T00:00:00Z",
  "0000-12-31T23:59:59-01:00",
  "9999-12-31T23:59:59-01:00",
  "0001-01-01T00:00:00+01:00",
  "tomorrow",
]) {
  test(`refuses ${JSON.stringify(sent)} as a time`, () => {
    assert.equal(read(readTime, sent), "invalid_date");
  });
}

test("refuses a number for a time", () => {
  assert.equal(read(readTime, 1_798_966_800), "wrong_type");
});

test("reads a whole number in an address", () => {
  const reader = fromText(integerReader(SAFE));

  assert.deepEqual(
    ["0", "-12", "9007199254740991"].map((sent) => read(reader, sent)),
    [0, -12, Number.MAX_SAFE_INTEGER],
  );
});

test("refuses in an address what is not written as a whole number", () => {
  const reader = fromText(integerReader(SAFE));
  const wrong = ["", "03", "-0", "+1", "1.0", "1e3", " 1", "9007199254740992"];

  assert.deepEqual(
    wrong.filter((sent) => read(reader, sent) !== "wrong_type"),
    [],
  );
});

test("reads a boolean in an address", () => {
  const reader = fromText(readBoolean);

  assert.deepEqual(
    ["true", "false", "1", "TRUE"].map((sent) => read(reader, sent)),
    [true, false, "wrong_type", "wrong_type"],
  );
});

test("keeps a number that is not in a text", () => {
  assert.equal(read(fromText(integerReader(SAFE)), 3), 3);
});

test("keeps in a text what looks like a number", () => {
  assert.equal(read(textReader({ min: 0, max: 10 }), "007"), "007");
});

test("refuses a text that is far too long without cutting it", (context) => {
  const cut = context.mock.method(Array, "from");

  assert.equal(
    read(textReader({ min: 0, max: 10 }), "a".repeat(21)),
    "wrong_length",
  );
  assert.equal(cut.mock.callCount(), 0);
});

test("refuses half of an emoji", () => {
  assert.equal(read(textReader({ min: 0, max: 10 }), "\ud83d"), "wrong_format");
});

test("says which choices and which numbers it accepts", () => {
  const path = FieldPath.root();
  choiceReader(["rent", "sale"])("gift", path.in("kind"));
  integerReader({ min: 1, max: 50 })(51, path.in("guests"));

  assert.deepEqual(path.faults, [
    {
      field: "kind",
      code: "unknown_choice",
      message: "must be one of: rent, sale",
      limits: { choices: ["rent", "sale"] },
    },
    {
      field: "guests",
      code: "out_of_range",
      message: "must be between 1 and 50",
      limits: { min: 1, max: 50 },
    },
  ]);
});
