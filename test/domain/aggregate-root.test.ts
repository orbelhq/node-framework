import assert from "node:assert/strict";
import { test } from "node:test";
import { WrongFieldValue } from "../../src/domain/field-type.ts";
import { AggregateRoot, integer, text } from "../../src/domain/index.ts";
import {
  Installment,
  InstallmentAlreadyPaid,
  type InstallmentId,
  InstallmentNotFound,
  Invoice,
  installmentId,
  invoiceId,
  Money,
} from "./invoices/invoice.ts";

interface Counted {
  readonly type: "Counted";
  readonly total: number;
}

class Counter extends AggregateRoot({ total: integer(0, 2) })<Counted> {
  count(): void {
    this.change({ total: this.total + 1 });
    this.record({ type: "Counted", total: this.total });
  }
}

const NOW = Temporal.Instant.from("2030-01-07T12:00:00Z");

function installment(id: InstallmentId): Installment {
  const due = new Money({ amount: 500, currency: "EUR" });

  return new Installment({ id, due, paidAt: null });
}

test("has no event before anything happens", () => {
  assert.deepEqual(Invoice.issue(invoiceId.new(), []).recordedEvents(), []);
});

test("changes the fields that a gesture names, and keeps the others", () => {
  const [id, paid, waiting] = [
    invoiceId.new(),
    installmentId.new(),
    installmentId.new(),
  ];
  const invoice = Invoice.issue(id, [installment(paid), installment(waiting)]);

  invoice.payInstallment(paid, NOW);

  assert.equal(invoice.id, id);
  assert.equal(invoice.isPaid, false);
  assert.deepEqual(
    invoice.installments.map((one) => one.paidAt),
    [NOW, null],
  );
});

test("records what happened", () => {
  const [id, only] = [invoiceId.new(), installmentId.new()];
  const invoice = Invoice.issue(id, [installment(only)]);

  invoice.payInstallment(only, NOW);

  assert.deepEqual(invoice.recordedEvents(), [
    { type: "InvoicePaid", invoiceId: id },
  ]);
});

test("records each event, in order", () => {
  const counter = new Counter({ total: 0 });

  counter.count();
  counter.count();

  assert.deepEqual(
    counter.recordedEvents().map((event) => event.total),
    [1, 2],
  );
});

test("keeps its state when a gesture writes a wrong value", () => {
  const counter = new Counter({ total: 2 });

  assert.throws(() => counter.count(), WrongFieldValue);
  assert.equal(counter.total, 2);
  assert.deepEqual(counter.recordedEvents(), []);
});

test("gives its events without letting anybody add one", () => {
  const counter = new Counter({ total: 0 });

  Array.prototype.push.call(counter.recordedEvents(), "forged");

  assert.deepEqual(counter.recordedEvents(), []);
});

test("records and changes nothing when it refuses", () => {
  const [paid, waiting] = [installmentId.new(), installmentId.new()];
  const invoice = Invoice.issue(invoiceId.new(), [
    installment(paid),
    installment(waiting),
  ]);
  invoice.payInstallment(paid, NOW);
  const before = invoice.installments;

  assert.throws(
    () => invoice.payInstallment(paid, NOW),
    InstallmentAlreadyPaid,
  );
  assert.throws(
    () => invoice.payInstallment(installmentId.new(), NOW),
    InstallmentNotFound,
  );
  assert.equal(invoice.installments, before);
  assert.deepEqual(invoice.recordedEvents(), []);
});

test("refuses a field that something else than its gestures writes", () => {
  const invoice = Invoice.issue(invoiceId.new(), []);

  assert.throws(() => Object.assign(invoice, { isPaid: true }), TypeError);
  assert.equal(invoice.isPaid, false);
});

test("keeps its list when the one that it received changes", () => {
  const received = [installment(installmentId.new())];
  const invoice = Invoice.issue(invoiceId.new(), received);

  received.pop();

  assert.equal(invoice.installments.length, 1);
});

test("refuses a field that has the name of something that it does", () => {
  assert.throws(() => AggregateRoot({ record: text() }), {
    message: 'An aggregate cannot have a field "record": the core uses it.',
  });
});
