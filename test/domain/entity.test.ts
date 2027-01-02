import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Installment,
  InstallmentAlreadyPaid,
  installmentId,
  Money,
} from "./invoices/invoice.ts";

const NOW = Temporal.Instant.from("2030-01-07T12:00:00Z");

test("gives the same one, changed, with its identifier", () => {
  const due = new Money({ amount: 500, currency: "EUR" });
  const id = installmentId.new();
  const waiting = new Installment({ id, due, paidAt: null });

  const paid = waiting.pay(NOW);

  assert.deepEqual([paid.id, paid.due, paid.paidAt], [id, due, NOW]);
  assert.equal(waiting.paidAt, null);
  assert.throws(() => paid.pay(NOW), InstallmentAlreadyPaid);
});

test("refuses, when it compiles, a copy made by hand", () => {
  type Copy = Pick<Installment, "id" | "due" | "paidAt" | "pay">;
  const copy: Copy extends Installment ? "accepted" : "refused" = "refused";

  assert.equal(copy, "refused");
});
