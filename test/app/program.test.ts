import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { parseEnv } from "node:util";
import { Program } from "../../src/app/program.ts";
import { Output } from "../../src/observability/output.ts";
import { RemoveBook } from "../routing/library.ts";
import { freePort, LOCAL, portOf } from "./running-program.ts";

const WRONG_PLACE = /^POST \/v1\/books:/;
const NO_ASYNC = /it has no async\.$/;
const PORT_TAKEN = /^The port \d+ cannot be opened\..* in PORT\.$/;
const SERVER = `
DATABASE_URL=sqlite::memory:
TRUSTED_PROXIES=none
LOG_LEVEL=error
`;

test("a wrong route stops the start", async () => {
  const program = new Program(parseEnv(LOCAL), new Output(process.stdout));

  await assert.rejects(
    program.start(({ route }) => {
      route.post("/v1/books", new RemoveBook(), 204).public();
    }),
    { message: WRONG_PLACE },
  );
});

test("a function that waits stops the start", async () => {
  const program = new Program(parseEnv(LOCAL), new Output(process.stdout));
  const connect = (): unknown => Promise.resolve();

  await assert.rejects(program.start(connect), { message: NO_ASYNC });
});

test("a port that is taken stops the start, and says what to do", async () => {
  const other = createServer().listen(0);
  await once(other, "listening");
  const port = portOf(other);
  const given = parseEnv(`${LOCAL}PORT=${port}`);
  const program = new Program(given, new Output(process.stdout));

  await assert.rejects(
    program.start(() => undefined),
    { message: PORT_TAKEN },
  );
  other.close();
});

test("says that it stops 5 seconds before it does", async () => {
  const port = await freePort();
  const given = parseEnv(`${SERVER}PORT=${port}`);
  const program = new Program(given, new Output(process.stdout));
  await program.start(() => undefined);
  const askedAt = performance.now();
  const stopped = program.stop();
  const ready = await fetch(`http://127.0.0.1:${port}/health/ready`);
  await stopped;

  assert.equal(ready.status, 503);
  assert.ok(performance.now() - askedAt >= 4_990);
});

test("a local stop waits for nobody", async () => {
  const given = parseEnv(`${LOCAL}LOG_LEVEL=error\nPORT=${await freePort()}`);
  const program = new Program(given, new Output(process.stdout));
  await program.start(() => undefined);
  const askedAt = performance.now();
  await program.stop();

  assert.ok(performance.now() - askedAt < 1_000);
});
