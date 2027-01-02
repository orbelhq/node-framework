import { Decimal } from "../domain/decimal.ts";
import { isSingleValue, isValueObject } from "../domain/value-object.ts";

/** Each time has three decimals, always in UTC. */
export function writeJson(shown: object): string {
  return JSON.stringify(plain(shown));
}

/** An entity never leaves whole: its fields are for the business. */
class NotShown extends TypeError {}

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

  if (value.constructor !== Object && !isValueObject(value)) {
    throw new NotShown(`${value.constructor.name} is shown by no view.`);
  }

  return isSingleValue(value)
    ? plain(Object.values(value)[0])
    : Object.fromEntries(
        Object.entries(value).map(([name, one]) => [name, plain(one)]),
      );
}
