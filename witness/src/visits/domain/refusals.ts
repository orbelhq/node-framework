import { Invalid } from "@orbelhq/node-framework/domain";

export class PhoneNumberInvalid extends Invalid {
  constructor() {
    super("A phone number starts with + and the country code.");
  }
}

export class InvalidEmail extends Invalid {
  constructor() {
    super("An e-mail address is written as ada@example.com.");
  }
}

export class CountryCodeInvalid extends Invalid {
  constructor() {
    super("A country code has two capital letters.");
  }
}
