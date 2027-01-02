import assert from "node:assert/strict";
import nodeConsole from "node:console";
import { test } from "node:test";
import { libraryConsole } from "../../src/observability/library-console.ts";
import { WrittenLogs } from "./lines.ts";

const METHODS = [
  ["debug", "debug"],
  ["trace", "debug"],
  ["log", "info"],
  ["info", "info"],
  ["dir", "info"],
  ["dirxml", "info"],
  ["table", "info"],
  ["warn", "warn"],
  ["error", "error"],
] as const;

for (const [method, level] of METHODS) {
  test(`what a package writes with ${method} is a line of level ${level}`, () => {
    const logs = new WrittenLogs("debug");

    libraryConsole(logs.logger)[method]("Library message");

    const line = logs.only();
    assert.equal(line["event.name"], "library.message");
    assert.equal(line.message, "Library message");
    assert.equal(line.level, level);
  });
}

test("never writes what an object holds", () => {
  const logs = new WrittenLogs();
  const secret = { password: "hunter2" };

  libraryConsole(logs.logger).log("%s %o %j", secret, secret, secret, 5, null);

  assert.equal(
    logs.only().message,
    "[redacted] '[redacted]' \"[redacted]\" 5 null",
  );
});

const HIDING = [
  ["log", "[redacted] [redacted]"],
  ["dir", "[redacted]"],
  ["dirxml", "[redacted] [redacted]"],
  ["table", "[redacted]"],
] as const;

for (const [method, hidden] of HIDING) {
  test(`hides an object and a function that ${method} receives`, () => {
    const logs = new WrittenLogs();
    const console = libraryConsole(logs.logger);

    console[method]([{ password: "hunter2" }], { depth: 5 });
    console[method](() => "hunter2");

    assert.deepEqual(
      logs.all().map(({ message }) => message),
      [hidden, "[redacted]"],
    );
  });
}

test("has every method of the console that it replaces", () => {
  const ours = libraryConsole(new WrittenLogs().logger);

  assert.deepEqual(
    Object.keys(nodeConsole).filter((name) => !(name in ours)),
    [],
  );
});

test("writes nothing under the level that is asked", () => {
  const logs = new WrittenLogs();

  libraryConsole(logs.logger).debug("Library message");

  assert.deepEqual(logs.all(), []);
});

test("writes an error with its causes", () => {
  const logs = new WrittenLogs();

  libraryConsole(logs.logger).error("Lost:", new RangeError("Too far"));

  const line = logs.only();
  assert.equal(line.message, "Lost: RangeError");
  assert.equal(line["exception.message"], "Too far");
});

test("writes what the other methods say", () => {
  const logs = new WrittenLogs();
  const console = libraryConsole(logs.logger);

  console.count("calls");
  console.assert(false, "Broken", { password: "hunter2" });

  assert.deepEqual(
    logs.all().map((line) => [line.level, line.message]),
    [
      ["info", "calls: 1"],
      ["warn", "Assertion failed: Broken [redacted]"],
    ],
  );
});
