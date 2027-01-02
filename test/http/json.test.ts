import assert from "node:assert/strict";
import { test } from "node:test";
import { Entity, identifier, integer } from "../../src/domain/index.ts";
import { writeJson } from "../../src/http/json.ts";

const lineId = identifier("LineId");

class Line extends Entity({ id: lineId, secretPrice: integer() }) {}

test("never writes an entity, even hidden in an answer", () => {
  const line = new Line({ id: lineId.of("1"), secretPrice: 5 });

  assert.throws(() => writeJson({ lines: [line] }), {
    message: "Line is shown by no view.",
  });
});
