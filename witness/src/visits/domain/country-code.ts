import { text, ValueObject } from "@orbelhq/node-framework/domain";
import { CountryCodeInvalid } from "./refusals.ts";
import { checkWriting, type WrittenText } from "./written-text.ts";

const COUNTRY_CODE = /^[A-Z]{2}$/;

export class CountryCode extends ValueObject({ value: text() }) {
  constructor(given: WrittenText) {
    super(given);
    checkWriting(this, COUNTRY_CODE, CountryCodeInvalid);
  }
}
