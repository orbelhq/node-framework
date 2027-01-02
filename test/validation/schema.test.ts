import assert from "node:assert/strict";
import { test } from "node:test";
import { pageRequest } from "../../src/application/page-request.ts";
import type { FieldType } from "../../src/domain/field-type.ts";
import {
  boolean,
  Entity,
  identifier,
  integer,
  list,
  optional,
  text,
} from "../../src/domain/index.ts";
import { input } from "../../src/validation/input.ts";
import { WrongInput } from "../../src/validation/object-reader.ts";
import { Schema } from "../../src/validation/schema.ts";
import { listVisitsInput, Period, parsed, received } from "./visits.ts";

test("reads a page beside the other fields", () => {
  const list = new Schema({ isText: true }).input(listVisitsInput);

  assert.deepEqual(
    received(
      list,
      new Map([
        ["limit", "50"],
        ["cursor", "x"],
        ["kind", "sale"],
      ]),
    ),
    [{ kind: "sale", page: { limit: 50, cursor: "x" } }, []],
  );
});

test("gives values that the action cannot change", () => {
  const reader = new Schema().input(
    input({ page: pageRequest, tags: optional(list(text()), ["new"]) }),
  );
  const [value] = received(reader, new Map());

  assert.ok(typeof value === "object" && value !== null);
  assert.deepEqual(Object.values(value).map(Object.isFrozen), [true, true]);
});

test("reads a page alone, of 20 things when nothing is said", () => {
  const page = new Schema({ isText: true }).input(pageRequest);

  assert.deepEqual(received(page, new Map()), [{ limit: 20, cursor: "" }, []]);
  assert.deepEqual(received(page, new Map([["limit", "101"]])), [
    undefined,
    ["limit out_of_range"],
  ]);
});

test("follows the largest page of the route", () => {
  const pageOf = (maxPage: number, limit: string): readonly string[] =>
    received(
      new Schema({ isText: true, maxPage }).input(pageRequest),
      new Map([["limit", limit]]),
    )[1];
  const small = new Schema({ maxPage: 5 }).input(pageRequest);

  assert.deepEqual(pageOf(500, "500"), []);
  assert.deepEqual(pageOf(500, "501"), ["limit out_of_range"]);
  assert.deepEqual(received(small, new Map())[0], { limit: 5, cursor: "" });
});

test("reads a field that the caller writes in a header", () => {
  const elsewhere = new Map([["guests", "X-Guests"]]);
  const reader = new Schema({ elsewhere }).input(
    input({ guests: integer(), rooms: integer() }),
  );

  assert.deepEqual(
    received(
      reader,
      new Map<string, string | number>([
        ["X-Guests", "3"],
        ["rooms", 2],
      ]),
    ),
    [{ guests: 3, rooms: 2 }, []],
  );
  assert.deepEqual(received(reader, parsed('{"guests":3,"rooms":"2"}'))[1], [
    "X-Guests required",
    "rooms wrong_type",
    "guests unknown_field",
  ]);
});

class Invoice extends Entity({ id: identifier("Invoice") }) {}

function inInput(type: FieldType): FieldType {
  return input({ wrong: type });
}

for (const [name, type] of Object.entries({
  "an entity": inInput(Invoice),
  "an entity in a list": inInput(list(Invoice)),
  "a field alone": text(),
  "a class of values alone": Period,
})) {
  test(`refuses at the start to receive ${name}`, () => {
    assert.throws(() => new Schema().input(type), WrongInput);
  });
}

for (const [name, type] of Object.entries({
  "a list": list(text()),
  "an object": input({ name: text() }),
  "a value with two fields": Period,
})) {
  test(`refuses at the start ${name} in an address`, () => {
    assert.throws(() => new Schema({ isText: true }).input(inInput(type)), {
      message: "wrong has several values. Only a JSON body holds them.",
    });
  });
}

test("reads an object written in the input itself", () => {
  const nested = input({ guest: input({ isAdult: boolean() }) });
  const reader = new Schema().input(nested);

  assert.ok(nested.accepts({ guest: { isAdult: true } }));
  assert.deepEqual(received(reader, parsed('{"guest":{"isAdult":1}}'))[1], [
    "guest.isAdult wrong_type",
  ]);
});

test("refuses at the start two fields that the caller writes the same way", () => {
  const twice = input({ limit: integer(), page: pageRequest });
  const elsewhere = new Map([["shop", "page"]]);

  assert.throws(() => new Schema().input(twice), WrongInput);
  assert.throws(
    () =>
      new Schema({ elsewhere }).input(input({ shop: text(), page: text() })),
    WrongInput,
  );
});
