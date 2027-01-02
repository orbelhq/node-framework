import assert from "node:assert/strict";
import { test } from "node:test";
import { Decimal, integer, text, ValueObject } from "../../src/domain/index.ts";
import { columnValue, decimalIn } from "../../src/persistence/values.ts";

class Email extends ValueObject({ value: text() }) {}
class Money extends ValueObject({ amount: integer(), currency: text() }) {}

const NOT_STORED = /stored/;
const TIME = Temporal.Instant.from("2027-01-02T23:04:05.678999-02:00");

test("stores each value of a project in a form that the three databases sort", () => {
  const given = [
    "é",
    3,
    true,
    null,
    TIME,
    new Decimal("-1.25"),
    new Email({ value: "a@b.test" }),
    new Decimal("999999999999.999999"),
  ];

  assert.deepEqual(given.map(columnValue), [
    "é",
    3n,
    true,
    null,
    "2027-01-03 01:04:05.678",
    -1_250_000n,
    "a@b.test",
    999_999_999_999_999_999n,
  ]);
});

test("gives back the decimal that it stored", () => {
  for (const digits of ["0.000001", "-12.5", "999999999999.999999"]) {
    const stored = columnValue(new Decimal(digits));

    assert.equal(decimalIn(BigInt(String(stored))).value, digits);
  }
});

test("refuses a decimal that does not fit", () => {
  for (const digits of ["0.0000001", "1000000000000"]) {
    assert.throws(() => columnValue(new Decimal(digits)), {
      message:
        "A stored number has at most 12 digits before the point and 6 after.",
    });
  }
});

test("refuses what it would store wrong", () => {
  const given = [
    0.5,
    2 ** 53,
    "a\0b",
    "half \ud83d",
    Temporal.Instant.from("+012027-01-01T00:00:00Z"),
    new Date(),
    { a: 1 },
    Object.create(null),
    undefined,
    new Money({ amount: 1, currency: "XOF" }),
  ];

  for (const value of given) {
    assert.throws(() => columnValue(value), NOT_STORED);
  }
});
