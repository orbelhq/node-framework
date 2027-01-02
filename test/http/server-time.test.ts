import assert from "node:assert/strict";
import { once } from "node:events";
import { type TestContext, test } from "node:test";
import { setImmediate, setTimeout as wait } from "node:timers/promises";
import { TimeLimits } from "../../src/http/time-limits.ts";
import { AddBook, endpointsOf } from "../routing/library.ts";
import { ListeningServer, ShowLongText } from "./server-library.ts";

const STOPPED = /server stopped/;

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

test("who calls at the end of a stop does not hold it", async (context) => {
  const pause = new Pause();
  const endpoints = endpointsOf((route) => {
    route.post("/v1/texts", new ShowLongText()).public();
    route.post("/v1/pauses", pause, 204).public();
  });
  const server = await ListeningServer.start(context, endpoints);
  const pass = stopTime(context);
  const kept = server.connect();
  await neverRead(server, "/v1/texts");
  const closed = server.server.close();
  pass(24.5);
  kept.write("POST /v1/pauses HTTP/1.1\r\nHost: a\r\n\r\n");
  await pause.started();
  pass(0.5);
  await closed;
  pause.end();

  assert.equal(server.logs.all().length, 3);
});

const texts = endpointsOf((route) => {
  route.post("/v1/texts", new ShowLongText()).public();
  route
    .post("/v1/short-texts", new ShowLongText())
    .public()
    .timeout("1 second");
});

/** It comes back when the answer arrives, and reads none of it. */
async function neverRead(server: ListeningServer, path: string): Promise<void> {
  const socket = server.connect();
  socket.write(`POST ${path} HTTP/1.1\r\nHost: a\r\n\r\n`);
  await once(socket, "readable");
}

test("a stop ends, even when an answer is never read", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const pass = stopTime(context);
  await neverRead(server, "/v1/texts");
  const closed = server.server.close();
  pass(25);
  await closed;

  assert.equal(server.logs.all().length, 1);
});

test("nobody holds an answer without reading it", async (context) => {
  const server = await ListeningServer.start(context, texts);
  await neverRead(server, "/v1/short-texts");
  await wait(2_500);
  await server.server.close();
  const sending = server.logs.only()["step.send_ms"];

  assert.ok(Number(sending) >= 990 && Number(sending) < 3_000);
});

test("who reads slowly has the whole answer", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const socket = server.connect();
  socket.end("POST /v1/short-texts HTTP/1.1\r\nHost: a\r\n\r\n");
  let size = 0;

  for await (const piece of socket) {
    size += piece.length;
    await wait(size < 16_000_000 ? 6 : 0);
  }

  await server.server.close();
  assert.ok(size > 20_000_000);
  assert.ok(Number(server.logs.only()["step.send_ms"]) > 1_000);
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
