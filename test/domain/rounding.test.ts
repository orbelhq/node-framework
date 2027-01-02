import assert from "node:assert/strict";
import { test } from "node:test";
import { WrongCalculation } from "../../src/domain/decimal-error.ts";
import { Decimal, type RoundingMode } from "../../src/domain/index.ts";

const MODES = [
  "ceil",
  "floor",
  "expand",
  "trunc",
  "halfCeil",
  "halfFloor",
  "halfExpand",
  "halfTrunc",
  "halfEven",
] as const satisfies readonly RoundingMode[];

const NUMBERS = ["0.025", "0.035", "0.0251", "0.0249", "0.02", "0.002", "0"];
const SIGNED = NUMBERS.flatMap((value) => [value, `-${value}`]);

/** JavaScript rounds the text itself, so it is right for these few digits. */
function roundedByJavaScript(
  value: string,
  roundingMode: RoundingMode,
): string {
  const options = { maximumFractionDigits: 2, roundingMode } as const;
  const format = new Intl.NumberFormat("en", {
    ...options,
    signDisplay: "negative",
  });

  return format.format(Number(value));
}

for (const mode of MODES) {
  test(`rounds with ${mode} as JavaScript does`, () => {
    assert.deepEqual(
      SIGNED.map((value) => new Decimal(value).rounded(2, mode).value),
      SIGNED.map((value) => roundedByJavaScript(value, mode)),
    );
  });

  test(`rounds a division with ${mode} as JavaScript does`, () => {
    const hundred = new Decimal(100);

    assert.deepEqual(
      SIGNED.map(
        (value) =>
          new Decimal(value).times(hundred).dividedBy(hundred, 2, mode).value,
      ),
      SIGNED.map((value) => roundedByJavaScript(value, mode)),
    );
  });
}

const ONE = new Decimal(1);
const CALCULATIONS = {
  rounded: (places: number): Decimal => ONE.rounded(places, "trunc"),
  dividedBy: (places: number): Decimal => ONE.dividedBy(ONE, places, "trunc"),
  power: (places: number): Decimal => ONE.power(2, places, "trunc"),
  split: (places: number): Decimal => Decimal.sum(ONE.split([1, 1], places)),
};

for (const [name, calculate] of Object.entries(CALCULATIONS)) {
  test(`${name} accepts from 0 to 99 decimals`, () => {
    assert.deepEqual([calculate(0), calculate(99)], [ONE, ONE]);
  });

  test(`${name} refuses another number of decimals`, () => {
    for (const places of [-1, 100, 1.5]) {
      assert.throws(() => calculate(places), {
        message: `A result has from 0 to 99 decimals, not ${places}.`,
      });
    }
  });
}

test("its refusals are mistakes of the code", () => {
  assert.throws(() => ONE.rounded(-1, "trunc"), WrongCalculation);
});
