import { Decimal } from "../domain/decimal.ts";
import { isSingleValue } from "../domain/value-object.ts";

/** Each time has three decimals, always in UTC. */
export function writeJson(shown: object): string {
  return JSON.stringify(plain(shown));
}

/** The same value, only made of what JSON knows. */
function plain(value: unknown): unknown {
  if (typeof value !== "object" || value === null) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(plain);
  }

  if (value instanceof Temporal.Instant) {
    return value.toString({ smallestUnit: "millisecond" });
  }

  if (value instanceof Decimal) {
    return value.value;
  }

  return isSingleValue(value)
    ? plain(Object.values(value)[0])
    : Object.fromEntries(
        Object.entries(value).map(([name, one]) => [name, plain(one)]),
      );
}
