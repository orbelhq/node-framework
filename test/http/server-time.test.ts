import assert from "node:assert/strict";
import { once } from "node:events";
import { type TestContext, test } from "node:test";
import { inTime } from "../../src/http/time-limit.ts";
import { AddBook, endpointsOf } from "../routing/library.ts";
import { ListeningServer } from "./server-library.ts";

/** The clock of the program, that only the test moves. */
function stopTime(context: TestContext): (seconds: number) => void {
  const { timers } = context.mock;
  timers.enable({ apis: ["setTimeout"] });

  return (seconds) => timers.tick(seconds * 1_000);
}

test("nobody waits more than 15 seconds for a body", async (context) => {
  const books = endpointsOf((route) =>
    route.post("/v1/books", new AddBook(), 201).public(),
  );
  const server = await ListeningServer.start(context, books);
  const pass = stopTime(context);
  const socket = server.connect();
  socket.write(
    "POST /v1/books HTTP/1.1\r\nHost: a\r\nContent-Length: 50\r\nExpect: 100-continue\r\n\r\n",
  );
  await once(socket, "data");

  pass(14);
  await server.call("/health/live");
  assert.equal(socket.closed, false);

  pass(1);
  await once(socket, "close");
  await server.server.close();
  assert.equal(server.logs.only()["error.type"], "invalid_json");
});

test("a stop waits 25 seconds for an action, not more", async (context) => {
  const started = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const run = (): Promise<void> => {
    started.resolve();

    return ended.promise;
  };
  const endpoints = endpointsOf((route) =>
    route.post("/v1/pauses", { run }, 204).public(),
  );
  const server = await ListeningServer.start(context, endpoints);
  const pass = stopTime(context);
  const answer = server.call("/v1/pauses", { method: "POST" });
  await started.promise;
  const closed = server.server.close();

  pass(25);
  await closed;
  await assert.rejects(answer, { code: "ECONNRESET" });
  ended.resolve();
});

test("the limit of a request ends with it", async () => {
  const before = process.getActiveResourcesInfo();
  await inTime(30, () => Promise.resolve());

  assert.deepEqual(process.getActiveResourcesInfo(), before);
});
