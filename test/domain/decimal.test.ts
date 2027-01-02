import assert from "node:assert/strict";
import { test } from "node:test";
import {
  InvalidDecimal,
  WrongCalculation,
} from "../../src/domain/decimal-error.ts";
import { Decimal } from "../../src/domain/index.ts";

const WRITTEN = [
  ["12", "12"],
  ["1.250", "1.25"],
  ["12.000", "12"],
  ["100", "100"],
  ["0.005", "0.005"],
  ["-0.5", "-0.5"],
  ["-0.00", "0"],
  [-7, "-7"],
  [Number.MIN_SAFE_INTEGER, "-9007199254740991"],
] as const;

for (const [received, written] of WRITTEN) {
  test(`writes ${received} as ${written}`, () => {
    assert.equal(new Decimal(received).value, written);
  });
}

for (const value of [0.3, 2 ** 53, Number.NaN]) {
  test(`refuses ${value}, which has already lost digits`, () => {
    assert.throws(() => new Decimal(value), WrongCalculation);
  });
}

for (const value of ["", "1,25", "1.", ".5", "01.5", "1e3", "+1", "1.25\n"]) {
  test(`refuses ${JSON.stringify(value)}`, () => {
    assert.throws(() => new Decimal(value), {
      message:
        "A number is written as 12 or 1.5, with a point before its decimals.",
    });
  });
}

test("has at most 100 digits", () => {
  const longest = `${"9".repeat(60)}.${"9".repeat(40)}`;

  assert.equal(new Decimal(longest).value, longest);
  assert.throws(() => new Decimal(`${longest}9`), InvalidDecimal);
});

test("reads a long text in one pass", () => {
  const value = `0.${"0".repeat(50_000)}1`;
  const start = performance.now();

  assert.throws(() => new Decimal(value), InvalidDecimal);
  assert.ok(performance.now() - start < 1_000);
});

test("does not count the zeros that it does not write", () => {
  assert.equal(new Decimal(`1.${"0".repeat(150)}`).value, "1");
});

test("never changes", () => {
  const price = new Decimal("2.5");

  assert.throws(() => Object.assign(price, { value: "2" }), TypeError);
});

test("is written in a sentence", () => {
  assert.equal(`${new Decimal("2.50")} kg`, "2.5 kg");
});

test("refuses a result that is too long", () => {
  const largest = new Decimal("9".repeat(100));

  assert.throws(() => largest.plus(new Decimal(1)), {
    message: "A number has at most 100 digits.",
  });
});

test("compares two numbers", () => {
  const [nine, ten] = [new Decimal("9.5"), new Decimal(10)];

  assert.ok(nine.isLessThan(ten));
  assert.ok(!ten.isLessThan(new Decimal("10.0")));
  assert.ok(ten.isGreaterThan(nine));
  assert.ok(!ten.isGreaterThan(new Decimal("10.0")));
});

test("refuses the operators of JavaScript, which would lose digits", () => {
  const message =
    "Write one.plus(other) or one.isLessThan(other): + and < lose digits.";

  assert.throws(() => new Decimal(1) < new Decimal(2), { message });
  assert.throws(() => Number(new Decimal(1)), { message });
});

test("sorts a list", () => {
  const numbers = ["10", "-1", "9.5"].map((value) => new Decimal(value));
  const sorted = numbers.toSorted((one, other) => one.compareTo(other));

  assert.deepEqual(
    sorted.map((one) => one.value),
    ["-1", "9.5", "10"],
  );
});

test("knows an equal number, even when it is very large", () => {
  const large = new Decimal("100000000000000000001");

  assert.ok(new Decimal("1.50").equals(new Decimal("1.5")));
  assert.ok(!large.equals(new Decimal("100000000000000000002")));
});

test("knows zero, a whole number and what is below zero", () => {
  assert.ok(new Decimal("0.00").isZero());
  assert.ok(!new Decimal("0.01").isZero());
  assert.ok(new Decimal("2.0").isWhole());
  assert.ok(!new Decimal("2.5").isWhole());
  assert.ok(new Decimal("-0.001").isNegative());
  assert.ok(!new Decimal("-0.000").isNegative());
});

test("changes its sign", () => {
  assert.equal(new Decimal("1.5").negated().value, "-1.5");
  assert.equal(new Decimal("-1.5").absolute().value, "1.5");
  assert.equal(new Decimal("1.5").absolute().value, "1.5");
});
