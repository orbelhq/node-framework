import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { TraceContext } from "../../src/observability/trace-context.ts";
import { WrittenLogs } from "./lines.ts";

test("writes the fact, the time and the program", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_893_456_000_007 });
  const logs = new WrittenLogs();

  logs.log.info("receipt.sent", "Receipt sent", {
    "receipt.id": "r1",
  });

  assert.deepEqual(logs.only(), {
    timestamp: "2030-01-01T00:00:00.007Z",
    level: "info",
    message: "Receipt sent",
    "event.name": "receipt.sent",
    "service.name": "shop",
    "service.version": "1.4.0",
    "deployment.environment.name": "test",
    "receipt.id": "r1",
  });
});

test("writes each level from the one that is asked", () => {
  const logs = new WrittenLogs("debug");
  const log = logs.log;

  log.debug("a", "A");
  log.info("b", "B");
  log.warn("c", "C");
  log.error("d", "D");

  assert.deepEqual(
    logs.all().map((line) => line.level),
    ["debug", "info", "warn", "error"],
  );
});

test("writes no detail when nobody asks for it", () => {
  const logs = new WrittenLogs();
  const fact = { event: "a", message: "A", fields: {} };

  logs.log.debug("a", "A");
  logs.logger.write({ level: "debug", ...fact });

  assert.deepEqual(logs.all(), []);
});

test("hides a personal field, and the ones of the project", () => {
  const logs = new WrittenLogs("info", "birth_date");

  logs.log.info("a", "A", {
    email: "ada",
    birthDate: "1815",
    size: 1,
  });

  const { email, birthDate, size } = logs.only();
  assert.deepEqual([email, birthDate, size], ["[redacted]", "[redacted]", 1]);
});

test("never hides a field of the core", () => {
  const logs = new WrittenLogs("info", "message,address");
  const fields = { "exception.message": "Lost", "client.address": "::1" };

  logs.logger.write({ level: "info", event: "a", message: "A", fields });

  const line = logs.only();
  assert.deepEqual(
    [line.message, line["exception.message"], line["client.address"]],
    ["A", "Lost", "::1"],
  );
});

test("never lets a field replace one of the core", () => {
  const logs = new WrittenLogs();
  const { logger } = logs;
  const names = ["level", "request_id", "service.name"];
  const forged = Object.fromEntries(names.map((name) => [name, "forged"]));

  logger.withContext({ requestId: "r1" }, () => {
    logs.log.error("a", "A", forged);
  });

  const line = logs.only();
  assert.deepEqual(
    names.map((name) => line[name]),
    ["error", "r1", "shop"],
  );
});

test("writes an unexpected failure as an exception", () => {
  const logs = new WrittenLogs("warn");

  logs.logger.exception(new RangeError("Too far"));

  const line = logs.only();
  assert.equal(line["event.name"], "exception");
  assert.equal(line.level, "error");
  assert.equal(line["exception.type"], "RangeError");
});

test("says which request, trace and person a line is about", () => {
  const logs = new WrittenLogs();
  const trace = TraceContext.from("");
  const context = { requestId: "r1", trace, userId: "u1" };

  logs.logger.withContext(context, () => logs.log.info("a", "A"));

  const line = logs.only();
  assert.deepEqual(
    ["request_id", "trace_id", "span_id", "user.id"].map((name) => line[name]),
    ["r1", trace.id, trace.span, "u1"],
  );
});

async function serve(
  { logger, log }: WrittenLogs,
  id: string,
  time: number,
): Promise<void> {
  await logger.withContext({ requestId: id }, async () => {
    await wait(time);
    logger.withContext({ userId: `user of ${id}` }, () => log.info("a", "A"));
    log.info("b", "B");
  });
}

test("never mixes the identifiers of two requests at once", async () => {
  const logs = new WrittenLogs();

  await Promise.all([serve(logs, "slow", 20), serve(logs, "fast", 1)]);
  logs.log.info("c", "C");

  assert.deepEqual(
    logs.all().map((line) => [line.request_id, line["user.id"]]),
    [
      ["fast", "user of fast"],
      ["fast", undefined],
      ["slow", "user of slow"],
      ["slow", undefined],
      [undefined, undefined],
    ],
  );
});

test("writes what waits before the program ends", async () => {
  const logs = new WrittenLogs();

  logs.logger.exception(new Error("Lost"));
  await logs.logger.close();

  assert.equal(logs.only()["exception.message"], "Lost");
});
