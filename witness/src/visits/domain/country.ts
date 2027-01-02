import { Conflict, Missing } from "@orbelhq/node-framework/domain";
import type { CountryCode } from "./country-code.ts";
import { Money } from "./money.ts";

const CENTS_FOR_A_GUEST = 1_250;

/** What a visit costs, where it is possible. */
export function priceOf(code: CountryCode, guests: number): Money {
  if (code.value === "XX") {
    throw new CountryClosed();
  }

  if (code.value === "ZZ") {
    throw new CountryNotFound();
  }

  return new Money({ amount: guests * CENTS_FOR_A_GUEST, currency: "EUR" });
}

class CountryClosed extends Conflict {
  constructor() {
    super("This country receives nobody.");
  }
}

class CountryNotFound extends Missing {
  constructor() {
    super("This country does not exist.");
  }
}
