import assert from "node:assert/strict";
import { once } from "node:events";
import type { Socket } from "node:net";
import { type TestContext, test } from "node:test";
import { setImmediate, setTimeout as wait } from "node:timers/promises";
import { TimeLimits } from "../../src/http/time-limits.ts";
import { AddBook, endpointsOf } from "../routing/library.ts";
import {
  ListeningServer,
  neverRead,
  ShowLongText,
  stopTime,
} from "./server-library.ts";

/** So that the server sees it. */
const MILLISECONDS_TO_LEAVE = 100;
const STOPPED = /server stopped/;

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

/** An action that only the test ends. */
class Pause {
  readonly #started = Promise.withResolvers<void>();
  readonly #ended = Promise.withResolvers<void>();

  run(): Promise<void> {
    this.#started.resolve();

    return this.#ended.promise;
  }

  started(): Promise<void> {
    return this.#started.promise;
  }

  end(): void {
    this.#ended.resolve();
  }
}

test("a stop waits 25 seconds for an action, not more", async (context) => {
  const pause = new Pause();
  const endpoints = endpointsOf((route) =>
    route.post("/v1/pauses", pause, 204).public(),
  );
  const server = await ListeningServer.start(context, endpoints);
  const pass = stopTime(context);
  const answer = server.call("/v1/pauses", { method: "POST" });
  await pause.started();
  const closed = server.server.close();
  pass(24);
  await setImmediate();
  assert.deepEqual(server.logs.all(), []);

  pass(0.5);
  await closed;
  pause.end();
  const [exception, request] = server.logs.all();
  assert.equal((await answer).status, 500);
  assert.match(String(exception?.["exception.message"]), STOPPED);
  assert.equal(request?.["http.response.status_code"], 500);
});

interface LateCall {
  readonly server: ListeningServer;
  readonly caller: Socket;
  /** The last half second of the stop. */
  readonly end: () => Promise<void>;
}

/** Behind an answer that nobody reads, which holds the stop until its end. */
async function callLate(context: TestContext): Promise<LateCall> {
  const pause = new Pause();
  const endpoints = endpointsOf((route) => {
    route.post("/v1/texts", new ShowLongText()).public();
    route.post("/v1/pauses", pause, 204).public();
  });
  const server = await ListeningServer.start(context, endpoints);
  const pass = stopTime(context);
  const caller = server.connect();
  await neverRead(server);
  const closed = server.server.close();
  pass(24.5);
  caller.write("POST /v1/pauses HTTP/1.1\r\nHost: a\r\n\r\n");
  await pause.started();
  const end = async (): Promise<void> => {
    pass(0.5);
    await closed;
    pause.end();
  };

  return { server, caller, end };
}

test("who calls at the end of a stop does not hold it", async (context) => {
  const { server, end } = await callLate(context);
  await end();

  assert.equal(server.logs.all().length, 3);
});

test("a stop does not take the place of who left before", async (context) => {
  const { server, caller, end } = await callLate(context);
  caller.destroy();
  await wait(MILLISECONDS_TO_LEAVE);
  await end();
  const reasons = server.logs.all().map((line) => line["event.reason"]);

  assert.deepEqual(reasons.filter(Boolean).sort(), [
    "client_disconnected",
    "server_shutdown",
  ]);
});

const texts = endpointsOf((route) =>
  route.post("/v1/texts", new ShowLongText()).public(),
);

test("a stop ends, even when an answer is never read", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const pass = stopTime(context);
  await neverRead(server);
  const closed = server.server.close();
  pass(25);
  await closed;
  const line = server.logs.only();

  assert.equal(line["event.reason"], "server_shutdown");
  assert.equal(line["http.response.status_code"], 200);
  assert.equal(line.level, "info");
});

test("a stop does not take the place of a slow caller", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const pass = stopTime(context);
  await neverRead(server);
  pass(20);
  const closed = server.server.close();
  pass(10);
  await closed;

  assert.equal(server.logs.only()["event.reason"], "send_timeout");
});

test("the limit of a request ends with it", async () => {
  const before = process.getActiveResourcesInfo();
  await new TimeLimits().run(
    30,
    () => Promise.resolve(),
    () => undefined,
  );

  assert.deepEqual(process.getActiveResourcesInfo(), before);
});

test("an error that comes after the limit is still logged", async (context) => {
  const run = async (): Promise<void> => {
    await wait(1_100);
    throw new Error("Too late");
  };
  const endpoints = endpointsOf((route) =>
    route.post("/v1/pauses", { run }, 204).public().timeout("1 second"),
  );
  const server = await ListeningServer.start(context, endpoints);
  await server.call("/v1/pauses", { method: "POST" });
  await wait(200);
  const late = server.logs.all().at(-1);

  assert.equal(late?.["exception.message"], "Too late");
  assert.equal(late?.request_id, server.logs.all()[0]?.request_id);
});
