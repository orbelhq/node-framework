import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type InstallmentId,
  type InvoiceId,
  invoiceId,
} from "./invoices/invoice.ts";

const UUID_7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("keeps the text that it receives", () => {
  assert.equal(invoiceId.of("system"), "system");
});

test("refuses what is not a text", () => {
  assert.throws(() => Reflect.apply(invoiceId.of, null, [1]), {
    message: 'The field "InvoiceId" received a value that its type refuses.',
  });
});

test("a new one is a UUID of version 7", () => {
  assert.match(invoiceId.new(), UUID_7);
});

test("a new one begins with the time of its creation", () => {
  const before = Date.now();
  const time = Number.parseInt(
    invoiceId.new().replace("-", "").slice(0, 12),
    16,
  );

  assert.ok(time >= before && time <= Date.now());
});

test("a new one is never the same", () => {
  const values = Array.from({ length: 10_000 }, () => invoiceId.new());

  assert.equal(new Set(values).size, 10_000);
});

test("the compiler never takes one for another, or for a text", () => {
  type Accepts<Given> = Given extends InvoiceId ? "accepted" : "refused";
  const same: Accepts<InvoiceId> = "accepted";
  const another: Accepts<InstallmentId> = "refused";
  const plain: Accepts<string> = "refused";

  assert.deepEqual([same, another, plain], ["accepted", "refused", "refused"]);
});
