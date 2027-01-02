import { WrongCalculation } from "./decimal-error.ts";

/** Gives each weight its part, and one more unit to the first ones until nothing is left. */
export function splitUnits(
  units: bigint,
  weights: readonly number[],
): readonly bigint[] {
  const total = sum(weights.map(weightOf));

  if (total === 0n) {
    throw new WrongCalculation("One of the weights is above 0.");
  }

  const parts = weights.map((weight) => (units * BigInt(weight)) / total);
  const unit = units < 0n ? -1n : 1n;
  let left = units - sum(parts);

  return parts.map((part, position) => {
    if (left === 0n || weights[position] === 0) {
      return part;
    }

    left -= unit;

    return part + unit;
  });
}

function weightOf(weight: number): bigint {
  if (!Number.isSafeInteger(weight) || weight < 0) {
    throw new WrongCalculation("A weight is a whole number, 0 or more.");
  }

  return BigInt(weight);
}

function sum(values: readonly bigint[]): bigint {
  return values.reduce((total, value) => total + value, 0n);
}
