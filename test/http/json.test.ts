import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Entity,
  identifier,
  integer,
  text,
  ValueObject,
} from "../../src/domain/index.ts";
import { writeJson } from "../../src/http/json.ts";

const lineId = identifier("LineId");

class Line extends Entity({ id: lineId, secretPrice: integer() }) {}

test("never writes an entity, even hidden in an answer", () => {
  const line = new Line({ id: lineId.of("1"), secretPrice: 5 });

  assert.throws(() => writeJson({ lines: [line] }), {
    message: "An entity is shown by its own view({…}).",
  });
});

test("writes a field whose name is constructor", () => {
  class Car extends ValueObject({ constructor: text(), year: integer() }) {}
  const car = new Car({ constructor: "Peugeot", year: 1955 });

  assert.equal(
    writeJson({ constructor: "Renault", car }),
    '{"constructor":"Renault","car":{"constructor":"Peugeot","year":1955}}',
  );
});

test("writes an object without a prototype", () => {
  const shop = Object.assign(Object.create(null), { city: "Abidjan" });

  assert.equal(writeJson({ shop }), '{"shop":{"city":"Abidjan"}}');
});
