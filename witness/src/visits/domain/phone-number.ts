import { text, ValueObject } from "@orbelhq/node-framework/domain";
import { PhoneNumberInvalid } from "./refusals.ts";
import { checkWriting, type WrittenText } from "./written-text.ts";

const PHONE_NUMBER = /^\+[1-9]\d{7,14}$/;

export class PhoneNumber extends ValueObject({ value: text() }) {
  constructor(given: WrittenText) {
    super(given);
    checkWriting(this, PHONE_NUMBER, PhoneNumberInvalid);
  }
}
