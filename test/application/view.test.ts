import assert from "node:assert/strict";
import { test } from "node:test";
import { page } from "../../src/application/page.ts";
import { view, WrongView } from "../../src/application/view.ts";
import {
  AggregateRoot,
  Entity,
  identifier,
  integer,
  list,
  optional,
  text,
} from "../../src/domain/index.ts";

const lineId = identifier("LineId");

class Line extends Entity({
  id: lineId,
  quantity: integer(),
  secretPrice: integer(),
}) {}

class Order extends AggregateRoot({
  customer: text(),
  note: optional(text()),
  lines: list(Line),
  tags: list(text()),
  margin: integer(),
})<never> {}

const lineView = view({ id: lineId, quantity: integer() });
const orderView = view({
  customer: text(),
  note: optional(text()),
  lines: list(lineView),
  firstLine: optional(lineView),
  tags: list(text()),
});

const line = new Line({ id: lineId.of("1"), quantity: 2, secretPrice: 5 });
const order = new Order({
  customer: "ann",
  note: null,
  lines: [line],
  tags: ["new"],
  margin: 3,
});

test("shows the fields that it names, and no other one", () => {
  const withFirstLine = Object.assign(order, { firstLine: line });

  assert.deepEqual(orderView.of(withFirstLine), {
    customer: "ann",
    note: null,
    lines: [{ id: "1", quantity: 2 }],
    firstLine: { id: "1", quantity: 2 },
    tags: ["new"],
  });
});

test("gives a view that nobody can change", () => {
  const shown = view({ lines: list(lineView) }).of(order);

  assert.ok([shown, shown.lines, shown.lines[0]].every(Object.isFrozen));
});

test("names the field that has a wrong value", () => {
  const strict = view({ quantity: integer(1, 2) });

  assert.throws(() => strict.of({ quantity: 3 }), {
    message: 'The field "quantity" received a value that its type refuses.',
  });
});

for (const [name, type] of Object.entries({
  "an entity": Line,
  "an entity that can be missing": optional(Line),
  "a list of entities": list(Line),
})) {
  test(`refuses at the start to show ${name} without its view`, () => {
    assert.throws(() => view({ line: type }), WrongView);
  });
}

test("accepts a page only with its items and its cursor", () => {
  const lines = page(lineView);
  const item = { id: "1", quantity: 2 };
  const values = [
    { items: [], nextCursor: null },
    { items: [item], nextCursor: "next" },
    { items: [{ id: "1" }], nextCursor: null },
    { items: [], nextCursor: 1 },
    { items: [] },
    { items: "1", nextCursor: null },
    { nextCursor: null },
    [item],
    null,
    "page",
  ];

  assert.deepEqual(
    values.filter((value) => lines.accepts(value)),
    values.slice(0, 2),
  );
});
