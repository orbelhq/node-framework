import assert from "node:assert/strict";
import { test } from "node:test";
import type { Caller } from "../../src/application/caller.ts";
import { ANN, endpointsOf } from "../routing/library.ts";
import { ListeningServer } from "./server-library.ts";

const LOOPBACK = /127\.0\.0\.1$/;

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

test("says once a minute that a proxy is not declared", async (context) => {
  let now = 0;
  context.mock.method(performance, "now", () => now);
  const server = await ListeningServer.start(context);
  const call = (): Promise<unknown> =>
    server.call("/health/live", {
      headers: { "X-Forwarded-For": ANN.address },
    });
  await call();
  now = 59_999;
  await call();
  const { "event.name": event, "network.peer.address": address } =
    server.logs.only();
  now = 60_000;
  await call();

  assert.equal(event, "proxy.not_declared");
  assert.match(String(address), LOOPBACK);
  assert.equal(server.logs.all().length, 2);
});
