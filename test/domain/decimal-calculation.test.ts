import assert from "node:assert/strict";
import { test } from "node:test";
import {
  InvalidDecimal,
  WrongCalculation,
} from "../../src/domain/decimal-error.ts";
import { Decimal } from "../../src/domain/index.ts";

const SUMS = [
  ["0.1", "0.2", "0.3"],
  ["0.01", "0.05", "0.06"],
  ["-0.3", "0.1", "-0.2"],
  [
    "9".repeat(82),
    "0.000000000000000001",
    `${"9".repeat(82)}.000000000000000001`,
  ],
] as const;

for (const [one, other, sum] of SUMS) {
  test(`adds ${one} and ${other} without a loss`, () => {
    const added = new Decimal(one).plus(new Decimal(other));

    assert.equal(added.value, sum);
    assert.equal(added.minus(new Decimal(other)).value, one);
  });
}

test("adds a thousand times without drifting", () => {
  const cents = Array.from({ length: 1_000 }, () => new Decimal("0.01"));

  assert.equal(Decimal.sum(cents).value, "10");
  assert.equal(Decimal.sum([]).value, "0");
});

test("multiplies two very large numbers", () => {
  const large = new Decimal("9".repeat(50));

  assert.equal(
    large.times(large).value,
    `${"9".repeat(49)}8${"0".repeat(49)}1`,
  );
  assert.equal(new Decimal("1.5").times(new Decimal("-0.02")).value, "-0.03");
});

const QUOTIENTS = [
  ["10", "3", "3.33"],
  ["2", "3", "0.67"],
  ["6", "3", "2"],
  ["0", "3", "0"],
  ["1", "-3", "-0.33"],
  ["-2", "-3", "0.67"],
  ["0.1", "0.03", "3.33"],
  ["2.50001", "100", "0.03"],
] as const;

for (const [dividend, divisor, quotient] of QUOTIENTS) {
  test(`divides ${dividend} by ${divisor} into ${quotient}`, () => {
    const divided = new Decimal(dividend).dividedBy(
      new Decimal(divisor),
      2,
      "halfEven",
    );

    assert.equal(divided.value, quotient);
  });
}

test("refuses to divide by zero", () => {
  const [one, zero] = [new Decimal(1), new Decimal(0)];

  assert.throws(() => one.dividedBy(zero, 2, "trunc"), WrongCalculation);
  assert.throws(() => one.remainder(zero), WrongCalculation);
});

const REMAINDERS = [
  ["10", "3", "1"],
  ["-7", "3", "-1"],
  ["5.5", "2", "1.5"],
  ["1", "0.3", "0.1"],
] as const;

for (const [dividend, divisor, remainder] of REMAINDERS) {
  test(`divides ${dividend} by ${divisor} and leaves ${remainder}`, () => {
    const left = new Decimal(dividend).remainder(new Decimal(divisor));

    assert.equal(left.value, remainder);
  });
}

test("calculates a power", () => {
  const [rate, two] = [new Decimal("1.05"), new Decimal(2)];

  assert.equal(rate.power(12, 6, "halfEven").value, "1.795856");
  assert.equal(rate.power(0, 0, "halfEven").value, "1");
  assert.equal(
    two.power(100, 0, "trunc").value,
    "1267650600228229401496703205376",
  );
});

test("refuses a power that would take too long", () => {
  const near = new Decimal("1.000000001");

  assert.throws(() => near.power(1_000_000, 2, "halfEven"), InvalidDecimal);
});

test("accepts a power until its exact result has 20000 digits", () => {
  const [one, ten] = [new Decimal(1), new Decimal(10)];

  assert.equal(one.power(20_000, 0, "trunc").value, "1");
  assert.throws(() => one.power(20_001, 0, "trunc"), InvalidDecimal);
  assert.throws(() => ten.power(10_001, 0, "trunc"), {
    message: "This power is too large to be calculated.",
  });
});

test("refuses a power that is not a whole number, 0 or more", () => {
  const two = new Decimal(2);

  assert.throws(() => two.power(-1, 2, "halfEven"), WrongCalculation);
  assert.throws(() => two.power(0.5, 2, "halfEven"), WrongCalculation);
});
