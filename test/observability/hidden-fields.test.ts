import assert from "node:assert/strict";
import { test } from "node:test";
import { HiddenFields } from "../../src/observability/hidden-fields.ts";

const REFUSAL = /^RangeError: LOG_HIDDEN_FIELDS holds /;

const HIDDEN = [
  "password",
  "secret",
  "token",
  "authorization",
  "cookie",
  "credential",
  "api_key",
  "private_key",
  "email",
  "phone",
  "iban",
  "card_number",
  "pin",
  "otp",
  "customer.phone",
  "customerPhone",
  "Contact-Email",
  "customer phone",
  "customer/phone",
  "customer[phone]",
  "password$",
  "passWord",
  "customerEMail",
  "APIKey",
  "card_number.last",
  "birth_date",
  "customer.birthDate",
  "id",
];

for (const name of HIDDEN) {
  test(`hides the field ${name}`, () => {
    const hidden = new HiddenFields("birth_date, id");

    assert.equal(hidden.hide(name, "v-7f3a"), "[redacted]");
  });
}

for (const name of ["shipping.id", "receipt.count", "tokenized"]) {
  test(`shows the field ${name}, which only looks like a hidden one`, () => {
    assert.equal(new HiddenFields().hide(name, "v-7f3a"), "v-7f3a");
  });
}

for (const names of ["birth_date,", "birth date", "a|.*"]) {
  test(`refuses LOG_HIDDEN_FIELDS="${names}"`, () => {
    assert.throws(() => new HiddenFields(names), REFUSAL);
  });
}
