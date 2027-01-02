import {
  input,
  type QueriesOf,
  queries,
  read,
  view,
} from "@orbelhq/node-framework";
import {
  integer,
  optional,
  type ValueOf,
} from "@orbelhq/node-framework/domain";
import { CountryCode } from "../domain/country-code.ts";
import { Money } from "../domain/money.ts";

const getCountryInput = input({ guests: optional(integer(1, 50), 1) });
const countryView = view({
  countryCode: CountryCode,
  guests: integer(),
  price: Money,
});

export const countryQueries = queries({
  getCountry: read(CountryCode, getCountryInput, countryView),
});

export type GetCountryInput = ValueOf<typeof getCountryInput>;
export type CountryView = ValueOf<typeof countryView>;
export type CountryQueries = QueriesOf<typeof countryQueries>;
