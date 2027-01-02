import assert from "node:assert/strict";
import { once } from "node:events";
import { text as textOf } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { AddBook, endpointsOf } from "../routing/library.ts";
import { ListeningServer, ShowLongText } from "./server-library.ts";

const LIVE = /^HTTP\/1\.1 204 /;
const TOO_LARGE_THEN_LIVE = /^HTTP\/1\.1 413 [\s\S]*HTTP\/1\.1 204 /;
const TOO_LARGE = /^HTTP\/1\.1 413 /;
const TWO_ANSWERS = /^HTTP\/1\.1 204 [\s\S]*HTTP\/1\.1 204 /;
const CLOSE = /\r\nConnection: close\r\n/;
const HEAD =
  "POST /v1/books HTTP/1.1\r\nHost: a\r\nContent-Type: application/json\r\n";
const LAST =
  "GET /health/live HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n";
const KILOBYTE = 1_024;

const pauses = endpointsOf((route) =>
  route.post("/v1/pauses", { run: () => wait(200) }, 204).public(),
);
const books = endpointsOf((route) =>
  route.post("/v1/books", new AddBook(), 201).public().maxBody("1 KB"),
);

test("a body that stops in the middle is refused", async (context) => {
  const server = await ListeningServer.start(context, books);
  await textOf(server.connect().end(`${HEAD}Content-Length: 50\r\n\r\n{`));
  await server.server.close();

  assert.equal(server.logs.only()["error.type"], "invalid_json");
});

test("accepts the whole address that a proxy sends", async (context) => {
  const server = await ListeningServer.start(context);
  const request = LAST.replace("GET ", "GET http://shop.test");

  assert.match(await textOf(server.connect().end(request)), LIVE);
});

test("a body that is announced too long is not awaited", async (context) => {
  const server = await ListeningServer.start(context, books);
  const socket = server.connect();
  socket.write(`${HEAD}Content-Length: ${KILOBYTE + 1}\r\n\r\n`);
  const [answer] = await once(socket, "data");
  socket.destroy();

  assert.match(String(answer), TOO_LARGE);
});

test("a connection still serves after a body too long", async (context) => {
  const server = await ListeningServer.start(context, books);
  const socket = server.connect();
  const size = 200 * KILOBYTE;
  const body = `${size.toString(16)}\r\n${" ".repeat(size)}\r\n0\r\n\r\n`;
  socket.write(`${HEAD}Transfer-Encoding: chunked\r\n\r\n${body}${LAST}`);

  assert.match(await textOf(socket), TOO_LARGE_THEN_LIVE);
});

test("a stop waits for an answer that leaves slowly", async (context) => {
  const endpoints = endpointsOf((route) =>
    route.post("/v1/books", new ShowLongText()).public(),
  );
  const server = await ListeningServer.start(context, endpoints);
  const socket = server.connect();
  socket.write(`${HEAD}\r\n`);
  await once(socket, "readable");
  const closed = server.server.close();
  const answer = await textOf(socket);
  await closed;

  assert.ok(answer.endsWith('a"}'));
});

test("who still calls during a stop is answered, then leaves", async (context) => {
  const server = await ListeningServer.start(context, pauses);
  const socket = server.connect();
  socket.write("POST /v1/pauses HTTP/1.1\r\nHost: a\r\n\r\n");
  await wait(50);
  const closed = server.server.close();
  const answer = await textOf(socket);
  await closed;

  assert.match(answer, CLOSE);
});

test("the limit of an answer leaves the next one alone", async (context) => {
  const run = (): Promise<void> => wait(1_500);
  const endpoints = endpointsOf((route) => {
    route
      .post("/v1/first", { run: () => wait(0) }, 204)
      .public()
      .timeout("1 second");
    route.post("/v1/second", { run }, 204).public();
  });
  const server = await ListeningServer.start(context, endpoints);
  const socket = server.connect();
  const end = "HTTP/1.1\r\nHost: a\r\n";
  socket.write(
    `POST /v1/first ${end}\r\nPOST /v1/second ${end}Connection: close\r\n\r\n`,
  );

  assert.match(await textOf(socket), TWO_ANSWERS);
});
