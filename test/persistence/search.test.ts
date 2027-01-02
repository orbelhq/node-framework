import assert from "node:assert/strict";
import { test } from "node:test";
import { plainText } from "../../src/persistence/search.ts";

const TYPED = [
  ["  Éclairs,  au CAFÉ! ", "eclairs au cafe"],
  ["Œuvre", "oeuvre"],
  ["Ǿre", "ore"],
  ["Straße 12", "strasse 12"],
  ["100%_done", "100 done"],
  ["İstanbul", "istanbul"],
] as const;

test("keeps what people type", () => {
  for (const [typed, kept] of TYPED) {
    assert.equal(plainText(typed), kept);
  }
});

test("keeps the 255 first characters", () => {
  assert.equal(plainText("é".repeat(256)), "e".repeat(255));
  assert.equal(plainText(`${"a".repeat(254)} b`), "a".repeat(254));
});
