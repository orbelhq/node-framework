import assert from "node:assert/strict";
import { test } from "node:test";
import { Conflict, Invalid, Missing } from "../../src/domain/index.ts";
import {
  InstallmentAlreadyPaid,
  InstallmentNotFound,
  InvalidMoney,
} from "./invoices/invoice.ts";

class PINCodeWrong extends Invalid {}
class Sms2FaExpired extends Conflict {}

const NAMES = [
  [new InvalidMoney(), Invalid, "invalid_money"],
  [new InstallmentAlreadyPaid(), Conflict, "installment_already_paid"],
  [new InstallmentNotFound("No."), Missing, "installment_not_found"],
  [new PINCodeWrong("No."), Invalid, "pin_code_wrong"],
  [new Sms2FaExpired("No."), Conflict, "sms2_fa_expired"],
] as const;

for (const [refusal, kind, code] of NAMES) {
  test(`${refusal.constructor.name} is ${code}`, () => {
    assert.ok(refusal instanceof kind);
    assert.equal(refusal.code, code);
  });
}

test("says its sentence", () => {
  assert.equal(new InvalidMoney().message, "An amount is 0 or more.");
});
