import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEnv } from "node:util";
import { Program } from "../../src/app/program.ts";
import { Output } from "../../src/observability/output.ts";
import { RemoveBook } from "../routing/library.ts";
import { freePort, LOCAL } from "./running-program.ts";

const WRONG_PLACE = /^POST \/v1\/books:/;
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
