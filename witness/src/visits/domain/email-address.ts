import { text, ValueObject } from "@orbelhq/node-framework/domain";
import { InvalidEmail } from "./refusals.ts";
import { checkWriting, type WrittenText } from "./written-text.ts";

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class EmailAddress extends ValueObject({ value: text() }) {
  constructor(given: WrittenText) {
    super(given);
    checkWriting(this, EMAIL_ADDRESS, InvalidEmail);
  }
}
