import assert from "node:assert/strict";
import { test } from "node:test";
import { view } from "../../src/application/view.ts";
import type { Fields } from "../../src/domain/field-type.ts";
import {
  Entity,
  example,
  identifier,
  integer,
  list,
  optional,
  text,
  ValueObject,
} from "../../src/domain/index.ts";
import { storedField } from "../../src/persistence/stored-field.ts";
import { StoredView } from "../../src/persistence/stored-view.ts";
import { Address, orderId, orderView } from "./shop.ts";

const LINE = { product: "pen", quantity: 2 };

class Money extends ValueObject({ amount: integer(), currency: text() }) {}
class Broken extends ValueObject({ amount: integer() }) {
  constructor(values: { readonly amount: number }) {
    super(values);

    throw new Error("This class has a defect.");
  }
}
class Silent extends ValueObject({ city: optional(text()) }) {}
class Bag extends ValueObject({ tags: list(text()) }) {}

test("names the columns as the database does", () => {
  const stored = new StoredView(orderView);

  assert.equal(stored.thing, "order");
  assert.equal(
    stored.select("FROM orders"),
    [
      "SELECT id, status, priority, total, is_paid, placed_at, email",
      "address_city, address_street, address_floor FROM orders",
    ].join(", "),
  );
  assert.equal(stored.select("SELECT 1"), "SELECT 1");
});

test("names a thing of several words", () => {
  const id = optional(identifier("PurchaseOrderId"));

  assert.equal(new StoredView(view({ id })).thing, "purchase_order");
  assert.equal(new StoredView(view({ id: text() })).thing, "");
  assert.equal(new StoredView(view({ id: Money })).thing, "");
});

test("keeps the error of a class that has a defect", async () => {
  const stored = new StoredView(view({ price: Broken }));
  const source = { rows: async () => [] };

  await assert.rejects(stored.read([{ price: 1n }], source), {
    message: "This class has a defect.",
  });
});

test("shows each line of a list with its own view", async () => {
  const lineView = view({ product: text(), quantity: integer() });
  const stored = new StoredView(
    view({ id: orderId, lines: list(example(lineView, LINE)) }),
  );
  const source = {
    rows: async () => [
      Object.fromEntries([
        ["order_id", "a"],
        ["product", "pen"],
        ["quantity", 2n],
      ]),
    ],
  };

  assert.deepEqual(await stored.read([{ id: "a" }, { id: "b" }], source), [
    { id: "a", lines: [LINE] },
    { id: "b", lines: [] },
  ]);
});

test("refuses an entity inside of another one", () => {
  class Parcel extends Entity({ id: identifier("ParcelId") }) {}

  assert.throws(() => storedField(Parcel, "parcel"), {
    message:
      "The field of the column parcel cannot be stored. Write text(), or a ValueObject (D1).",
  });
});

const REFUSED: Readonly<Record<string, readonly [Fields, string]>> = {
  "a list without the identifier of its thing": [
    { lines: list(Address) },
    'A view that shows the list "lines" finds its lines by its id. Add id: orderId (D1).',
  ],
  "a list of simple values": [
    { id: orderId, tags: list(text()) },
    "The list of the table order_tags needs a ValueObject or a view({…}) for each line (D1).",
  ],
  "a view inside of another one": [
    { shop: view({ name: text() }) },
    "The field of the column shop cannot be stored. Write text(), or a ValueObject (D1).",
  ],
  "a list inside of a value": [
    { bag: Bag },
    "The field of the column bag cannot be stored. Write text(), or a ValueObject (D1).",
  ],
  "a value that can begin with nothing": [
    { address: Silent },
    "The first field of Silent is never empty: an empty column says that there is no value (C27).",
  ],
  "two fields for one column": [
    { price: Money, priceAmount: integer() },
    "The column price_amount has two uses. Give its field another name (D1).",
  ],
  "a column that the core keeps for itself": [
    { id: orderId, lines: list(view({ position: integer() })) },
    "The column position has two uses. Give its field another name (D1).",
  ],
};

for (const [name, [fields, message]] of Object.entries(REFUSED)) {
  test(`refuses ${name}`, () => {
    assert.throws(() => new StoredView(view(fields)), { message });
  });
}
