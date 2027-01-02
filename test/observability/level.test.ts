import assert from "node:assert/strict";
import { test } from "node:test";
import { lowestLevel, reaches } from "../../src/observability/level.ts";

const LEVELS = ["debug", "info", "warn", "error"] as const;

const SETTINGS = [
  ["debug", ["debug", "info", "warn", "error"]],
  ["info", ["info", "warn", "error"]],
  ["warn", ["warn", "error"]],
  ["error", ["warn", "error"]],
] as const;

for (const [setting, written] of SETTINGS) {
  test(`LOG_LEVEL=${setting} writes ${written.join(", ")}`, () => {
    const lowest = lowestLevel(setting);

    assert.deepEqual(
      LEVELS.filter((level) => reaches(level, lowest)),
      written,
    );
  });
}

for (const setting of ["", "INFO", "silent", "toString"]) {
  test(`refuses LOG_LEVEL="${setting}"`, () => {
    assert.throws(() => lowestLevel(setting), {
      message: `LOG_LEVEL is debug, info, warn or error, not "${setting}".`,
    });
  });
}
