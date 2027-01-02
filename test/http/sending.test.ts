import assert from "node:assert/strict";
import { once } from "node:events";
import type { Socket } from "node:net";
import { text as textOf } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import type { Endpoint } from "../../src/routing/endpoint.ts";
import { endpointsOf } from "../routing/library.ts";
import {
  ListeningServer,
  neverRead,
  ShowLongText,
  stopTime,
} from "./server-library.ts";

const TEXT = "POST /v1/texts HTTP/1.1\r\nHost: a\r\n";
const TWO_TEXTS = `${TEXT}\r\n${TEXT}Connection: close\r\n\r\n`;
/** For the bytes that are already on their way. */
const MILLISECONDS_TO_ARRIVE = 100;
const PIECE = 3_500_000;

const textsOf = (length?: number): readonly Endpoint[] =>
  endpointsOf((route) =>
    route
      .post("/v1/texts", new ShowLongText(length))
      .public()
      .timeout("1 second"),
  );
const texts = textsOf();

/** Nobody has read the answer yet, and only the test moves the clock. */
interface Waiting {
  readonly server: ListeningServer;
  readonly pass: (seconds: number) => void;
  readonly socket: Socket;
}

async function answering(
  context: TestContext,
  endpoints = texts,
): Promise<Waiting> {
  const server = await ListeningServer.start(context, endpoints);
  const pass = stopTime(context);
  const socket = await neverRead(server);
  await wait(MILLISECONDS_TO_ARRIVE);

  return { server, pass, socket };
}

async function read(socket: Socket, size: number): Promise<void> {
  for (let left = size; left > 0; ) {
    const piece: Buffer | null = socket.read();
    left -= piece?.length ?? 0;

    if (piece === null) {
      await once(socket, "readable");
    }
  }

  await wait(MILLISECONDS_TO_ARRIVE);
}

function timersOf(resources: readonly string[]): number {
  return resources.filter((name) => name === "Timeout").length;
}

test("nobody holds an answer without reading it", async (context) => {
  const { server, pass, socket } = await answering(context);
  pass(29);
  socket.write("\r\n\r\n");
  await wait(MILLISECONDS_TO_ARRIVE);
  assert.deepEqual(server.logs.all(), []);

  pass(1);
  await server.server.close();
  const line = server.logs.only();
  assert.equal(line["event.reason"], "send_timeout");
  assert.equal(line["http.response.status_code"], 200);
  assert.equal(line.level, "info");
});

test("who reads a part of the answer has 30 seconds more", async (context) => {
  const { server, pass, socket } = await answering(context);
  pass(29);
  await read(socket, PIECE);
  pass(29);
  const closed = server.server.close();
  const end = await textOf(socket);
  await closed;

  assert.ok(end.endsWith('a"}'));
  assert.equal(server.logs.only()["event.reason"], undefined);
});

test("nobody takes more than 5 minutes for an answer", async (context) => {
  const { server, pass, socket } = await answering(
    context,
    textsOf(50_000_000),
  );

  for (let seconds = 29; seconds <= 290; seconds += 29) {
    pass(29);
    await read(socket, PIECE);
  }

  pass(9);
  assert.deepEqual(server.logs.all(), []);
  pass(1);
  await server.server.close();

  assert.equal(server.logs.only()["event.reason"], "send_timeout");
});

test("the logs say that the caller left", async (context) => {
  const { server, socket } = await answering(context);
  socket.destroy();
  await server.server.close();

  assert.equal(server.logs.only()["event.reason"], "client_disconnected");
});

test("an answer behind another one does not count its wait", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const pass = stopTime(context);
  const socket = server.connect();
  socket.write(TWO_TEXTS);
  await once(socket, "readable");
  await wait(MILLISECONDS_TO_ARRIVE);
  pass(29);
  await read(socket, PIECE);
  pass(29);
  await textOf(socket);
  await server.server.close();

  assert.deepEqual(
    server.logs.all().map((line) => line["event.reason"]),
    [undefined, undefined],
  );
});

test("a caller too slow for one answer loses the next", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const pass = stopTime(context);
  const socket = server.connect();
  socket.write(TWO_TEXTS);
  await once(socket, "readable");
  await wait(MILLISECONDS_TO_ARRIVE);
  pass(30);
  await server.server.close();

  assert.deepEqual(
    server.logs.all().map((line) => line["event.reason"]),
    ["send_timeout", "send_timeout"],
  );
});

test("the limits of an answer end with it", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const before = timersOf(process.getActiveResourcesInfo());
  await server.call("/v1/texts", { method: "POST" });
  await server.server.close();

  assert.ok(timersOf(process.getActiveResourcesInfo()) <= before);
});

test("who leaves before two answers ends both", async (context) => {
  const server = await ListeningServer.start(context, texts);
  const socket = server.connect();
  socket.write(TWO_TEXTS);
  await once(socket, "readable");
  await wait(MILLISECONDS_TO_ARRIVE);
  socket.destroy();
  await server.server.close();

  assert.deepEqual(
    server.logs.all().map((line) => line["event.reason"]),
    ["client_disconnected", "client_disconnected"],
  );
});
