import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Decimal,
  decimal,
  integer,
  list,
  optional,
  text,
  ValueObject,
} from "../../src/domain/index.ts";
import { InvalidMoney, Money } from "./invoices/invoice.ts";

class Weight extends ValueObject({ kilograms: decimal() }) {}
class Grid extends ValueObject({ rows: list(list(integer())), by: text() }) {}
class Nickname extends ValueObject({ text: optional(text()) }) {}
class Name extends ValueObject({ first: text() }) {}
class Route extends ValueObject({ stops: list(text()), by: text() }) {}

/** What the compiler says of a copy made by hand, without the constructor. */
type IsValue<Value, Copy> = Copy extends Value ? "accepted" : "refused";

test("keeps the fields that the project gives it", () => {
  const price = new Money({ amount: 2995, currency: "EUR" });

  assert.equal(price.amount, 2995);
  assert.equal(price.currency, "EUR");
});

test("refuses what the project refuses", () => {
  assert.throws(() => new Money({ amount: -1, currency: "EUR" }), InvalidMoney);
});

test("gives a new value instead of changing", () => {
  const price = new Money({ amount: 1, currency: "EUR" });

  assert.equal(price.plus(price).amount, 2);
  assert.equal(price.amount, 1);
  assert.throws(() => Object.assign(price, { amount: 2 }), TypeError);
});

test("keeps its list when the one that it received changes", () => {
  const stops = ["Abidjan"];
  const route = new Route({ stops, by: "sea" });

  stops.push("Dakar");

  assert.deepEqual(route.stops, ["Abidjan"]);
  assert.throws(() => Object.assign(route.stops, ["Dakar"]), TypeError);
});

test("keeps each list inside a list", () => {
  const row = [1];
  const grid = new Grid({ rows: [row], by: "Ada" });

  row.push(2);

  assert.deepEqual(grid.rows, [[1]]);
  assert.ok(Object.isFrozen(grid.rows[0]));
});

test("refuses a value that its field does not accept", () => {
  const largest = Number.MAX_SAFE_INTEGER;
  const price = new Money({ amount: largest, currency: "EUR" });

  assert.throws(() => price.plus(price), {
    name: "TypeError",
    message: 'The field "amount" received a value that its type refuses.',
  });
});

test("keeps only the fields that it describes", () => {
  const sent = { amount: 1, currency: "EUR", discount: 1 };

  assert.deepEqual(Object.keys(new Money(sent)), ["amount", "currency"]);
});

test("refuses, when it compiles, a copy made by hand", () => {
  const copy: IsValue<Weight, { readonly kilograms: Decimal }> = "refused";
  const value: IsValue<Weight, Weight> = "accepted";

  assert.notEqual(copy, value);
});

test("is written alone in JSON when it has one field", () => {
  const weight = new Weight({ kilograms: new Decimal("1.250") });

  assert.equal(JSON.stringify({ weight }), '{"weight":"1.25"}');
  assert.equal(JSON.stringify(new Name({ first: "Ada" })), '"Ada"');
  assert.equal(JSON.stringify(new Nickname({ text: null })), "null");
});

test("is written as an object in JSON when it has several", () => {
  const price = new Money({ amount: 1, currency: "EUR" });

  assert.equal(JSON.stringify(price), '{"amount":1,"currency":"EUR"}');
});
