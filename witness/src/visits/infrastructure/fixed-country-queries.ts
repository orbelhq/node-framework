import type { Caller } from "@orbelhq/node-framework";
import type {
  CountryQueries,
  CountryView,
  GetCountryInput,
} from "../application/country-queries.ts";
import { priceOf } from "../domain/country.ts";
import type { CountryCode } from "../domain/country-code.ts";

export class FixedCountryQueries implements CountryQueries {
  async getCountry(
    _caller: Caller,
    countryCode: CountryCode,
    { guests }: GetCountryInput,
  ): Promise<CountryView> {
    return { countryCode, guests, price: priceOf(countryCode, guests) };
  }
}
