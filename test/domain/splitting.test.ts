import assert from "node:assert/strict";
import { test } from "node:test";
import { WrongCalculation } from "../../src/domain/decimal-error.ts";
import { Decimal } from "../../src/domain/index.ts";

const LARGEST = Number.MAX_SAFE_INTEGER;

const SPLITS = [
  ["three equal parts", "100", [1, 1, 1], ["33.34", "33.33", "33.33"]],
  ["two unequal parts", "0.05", [70, 30], ["0.04", "0.01"]],
  ["a part of nothing", "0.01", [0, 1, 1], ["0", "0.01", "0"]],
  ["a debt", "-100", [1, 1, 1], ["-33.34", "-33.33", "-33.33"]],
  ["nothing", "0", [1, 1], ["0", "0"]],
  ["the largest weights", "10", [LARGEST, LARGEST], ["5", "5"]],
] as const;

for (const [name, whole, weights, parts] of SPLITS) {
  test(`splits ${name} without losing the smallest unit`, () => {
    const split = new Decimal(whole).split(weights, 2);

    assert.deepEqual(
      split.map((part) => part.value),
      parts,
    );
    assert.equal(Decimal.sum(split).value, whole);
  });
}

test("splits an amount without decimals", () => {
  const parts = new Decimal(1_000).split([1, 1, 1], 0);

  assert.deepEqual(
    parts.map((part) => part.value),
    ["334", "333", "333"],
  );
});

for (const weights of [[], [0, 0], [2, -1], [0.5, 0.5], [2 ** 53]]) {
  test(`refuses the weights ${JSON.stringify(weights)}`, () => {
    assert.throws(() => new Decimal(1).split(weights, 2), WrongCalculation);
  });
}

test("refuses a number that the parts cannot keep", () => {
  assert.throws(() => new Decimal("0.005").split([1, 1], 2), {
    message: "0.005 has more than 2 decimals. Round it before it is split.",
  });
});
