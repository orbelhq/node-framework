import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import type { Caller } from "../../src/application/caller.ts";
import { readLine } from "../observability/lines.ts";
import { AddBook, ANN, endpointsOf } from "../routing/library.ts";
import { ListeningServer, type Sent } from "./server-library.ts";

const JSON_TYPE = { "Content-Type": "application/json" };
const STOPPING = /"service_unavailable"/;
const INTERNAL = /"internal"/;
const TOO_LONG = /more than 1 second/;
const LOOPBACK = /127\.0\.0\.1$/;

const books = endpointsOf((route) => {
  route.post("/v1/books", new AddBook(), 201).public();
  route.post("/v1/private-books", new AddBook(), 201);
  route.post("/v1/short-books", new AddBook(), 201).public().maxBody("1 KB");
});

function waiting(milliseconds: number): ReturnType<typeof endpointsOf> {
  const run = (): Promise<void> => wait(milliseconds);

  return endpointsOf((route) =>
    route.post("/v1/pauses", { run }, 204).public().timeout("1 second"),
  );
}

test("an answer has the headers of the core", async (context) => {
  const server = await ListeningServer.start(context, books);
  const answer = await server.call("/v1/books", {
    method: "POST",
    headers: { ...JSON_TYPE, "X-Request-Id": "order-42" },
    body: '{"title":"Emma"}',
  });

  assert.equal(answer.status, 201);
  assert.equal(answer.headers["cache-control"], "no-store");
  assert.equal(answer.headers["x-content-type-options"], "nosniff");
  assert.equal(answer.headers["x-request-id"], "order-42");
  assert.equal(answer.headers["strict-transport-security"], "max-age=31536000");
  assert.equal(
    answer.headers["content-length"],
    String(Buffer.byteLength(answer.body)),
  );
});

test("an answer without a body has no length", async (context) => {
  const server = await ListeningServer.start(context);
  const { headers } = await server.call("/health/live");

  assert.equal(headers["content-length"], undefined);
});

test("a local server does not ask for HTTPS", async (context) => {
  const server = await ListeningServer.start(context, [], true);
  const { headers } = await server.call("/health/live");

  assert.equal(headers["strict-transport-security"], undefined);
});

test("a line says the trace that the caller follows", async (context) => {
  const server = await ListeningServer.start(context);
  const trace = "4bf92f3577b34da6a3ce929d0e0e4736";
  const traceparent = `00-${trace}-00f067aa0ba902b7-01`;
  await server.call("/v1/films", { headers: { traceparent } });
  await server.server.close();

  assert.equal(server.logs.only().trace_id, trace);
});

test("each request writes one line once it is answered", async (context) => {
  const server = await ListeningServer.start(context, books);
  await server.call("/v1/books?shelf=secret", { method: "POST" });
  await server.server.close();
  const line = server.logs.only();

  assert.equal(line["event.name"], "http.request");
  assert.equal(line["http.request.method"], "POST");
  assert.equal(line["url.path"], "/v1/books");
  assert.equal(line["http.route"], "/v1/books");
  assert.equal(line["http.response.status_code"], 422);
  assert.equal(line["error.type"], "invalid_input");
  assert.equal(typeof line.request_id, "string");
});

test("who watches the server writes no line", async (context) => {
  const server = await ListeningServer.start(context);

  assert.equal((await server.call("/health/live")).status, 204);
  assert.equal((await server.call("/health/ready")).status, 204);
  await server.server.close();
  assert.deepEqual(server.logs.all(), []);
});

test("a server that stops is alive, and not ready", async (context) => {
  const server = await ListeningServer.start(context);
  server.health.stop();
  const ready = await server.call("/health/ready");

  assert.equal((await server.call("/health/live")).status, 204);
  assert.equal(ready.status, 503);
  assert.match(ready.body, STOPPING);
  await server.server.close();
  assert.equal(server.logs.only()["error.type"], "service_unavailable");
});

interface Refused {
  readonly path: string;
  readonly sent: Sent;
  readonly answer: readonly [status: number, code: string];
}

const REFUSED: Readonly<Record<string, Refused>> = {
  "an address that no route has": {
    path: "/v1/films",
    sent: {},
    answer: [404, "route_not_found"],
  },
  "a method that the address does not have": {
    path: "/v1/books",
    sent: { method: "DELETE" },
    answer: [405, "method_not_allowed"],
  },
  "a stranger on a route that is not public": {
    path: "/v1/private-books",
    sent: { method: "POST" },
    answer: [401, "unauthenticated"],
  },
  "a caller who reads something else than JSON": {
    path: "/v1/books",
    sent: { method: "POST", headers: { accept: "text/html" } },
    answer: [406, "not_acceptable"],
  },
  "a body that is not JSON": {
    path: "/v1/books",
    sent: { method: "POST", body: "title=Emma" },
    answer: [415, "unsupported_media_type"],
  },
  "a body that is announced too long": {
    path: "/v1/short-books",
    sent: {
      method: "POST",
      headers: { ...JSON_TYPE, "Content-Length": "1025" },
      body: " ".repeat(1_025),
    },
    answer: [413, "too_large"],
  },
  "a body that is too long without a word": {
    path: "/v1/short-books",
    sent: {
      method: "POST",
      headers: { ...JSON_TYPE, "Transfer-Encoding": "chunked" },
      body: " ".repeat(1_025),
    },
    answer: [413, "too_large"],
  },
};

for (const [name, { path, sent, answer }] of Object.entries(REFUSED)) {
  test(`refuses ${name}`, async (context) => {
    const server = await ListeningServer.start(context, books);
    const { status, body } = await server.call(path, sent);
    const problem = readLine(body);

    assert.deepEqual([status, problem.code], answer);
  });
}

test("an action that takes too long gets no more time", async (context) => {
  const server = await ListeningServer.start(context, waiting(1_100));
  const { status, body } = await server.call("/v1/pauses", { method: "POST" });
  await server.server.close();
  const [exception, request] = server.logs.all();

  assert.equal(status, 500);
  assert.match(body, INTERNAL);
  assert.match(String(exception?.["exception.message"]), TOO_LONG);
  assert.equal(request?.level, "error");
  assert.equal(typeof request?.["step.action_ms"], "number");
  assert.equal(typeof request?.["step.send_ms"], "number");
});

test("accepts the longest body", async (context) => {
  const server = await ListeningServer.start(context, books);
  const body = '{"title":"Emma"}'.padEnd(1_024);
  const sent = { method: "POST", headers: JSON_TYPE, body };

  assert.equal((await server.call("/v1/short-books", sent)).status, 201);
});

test("an action knows the address of its caller", async (context) => {
  const addresses: string[] = [];
  const run = async ({ address }: Caller): Promise<void> => {
    addresses.push(address);
  };
  const endpoints = endpointsOf((route) =>
    route.post("/v1/visits", { run }, 204).public(),
  );
  const server = await ListeningServer.start(context, endpoints);
  await server.call("/v1/visits", { method: "POST" });

  assert.deepEqual(addresses, ["127.0.0.1"]);
});

test("a server that stops answers who is already there", async (context) => {
  const server = await ListeningServer.start(context, waiting(200));
  const answer = server.call("/v1/pauses", { method: "POST" });
  await wait(100);
  await server.server.close();

  assert.equal((await answer).status, 204);
  await assert.rejects(server.call("/health/live"), { code: "ECONNREFUSED" });
});

test("says once that a proxy is not declared", async (context) => {
  const server = await ListeningServer.start(context);
  const headers = { "X-Forwarded-For": ANN.address };
  await server.call("/health/live", { headers });
  await server.call("/health/live", { headers });
  const line = server.logs.only();

  assert.equal(line["event.name"], "proxy.not_declared");
  assert.match(String(line["network.peer.address"]), LOOPBACK);
});
