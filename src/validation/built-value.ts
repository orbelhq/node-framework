import { InvalidDecimal } from "../domain/decimal-error.ts";
import { Invalid } from "../domain/domain-error.ts";
import type { FieldPath } from "./faults.ts";
import type { ReadValue } from "./value.ts";

/** Builds only from a value that was accepted. */
export function whole(
  read: ReadValue,
  build: (value: unknown, path: FieldPath) => unknown,
): ReadValue {
  return (sent, path) => {
    const value = read(sent, path);

    return path.isRefused ? undefined : build(value, path);
  };
}

/** The business refuses in its own words. Any other error is a failure. */
export function built(build: () => unknown, path: FieldPath): unknown {
  try {
    return build();
  } catch (error) {
    if (error instanceof Invalid) {
      return path.refuse(error.code, error.message);
    }

    if (error instanceof InvalidDecimal) {
      return path.refuse("invalid_decimal", error.message);
    }

    throw error;
  }
}
