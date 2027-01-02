import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { freePort, LOCAL, RunningProgram } from "./running-program.ts";

const STEPS = [
  "step.logs_ms",
  "step.settings_ms",
  "step.assembly_ms",
  "step.checks_ms",
  "step.listen_ms",
];
const LOG_LEVEL = /^LOG_LEVEL is debug, info, warn or error\.\n$/;

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  test(`serves until ${signal}, then stops`, async () => {
    const port = await freePort();
    const program = await RunningProgram.serve(port);
    const answer = await fetch(`http://127.0.0.1:${port}/v1/countries/FR`);
    program.signal(signal);
    const { code, lines, said } = await program.end();

    assert.equal(answer.status, 200);
    assert.equal(code, 0);
    assert.equal(said, "");
    assert.deepEqual(
      lines.map((line) => line["event.name"]),
      ["sys_startup", "http.request", "sys_shutdown"],
    );
    assert.deepEqual(
      Object.keys(lines[0] ?? {}).filter((field) => field.startsWith("step.")),
      STEPS,
    );
  });
}

test("a second signal does not cut who is already there", async () => {
  const port = await freePort();
  const program = await RunningProgram.serve(port);
  const answer = fetch(`http://127.0.0.1:${port}/v1/pauses/1`);
  await wait(300);
  program.signal("SIGTERM");
  await wait(200);
  program.signal("SIGTERM");

  assert.equal((await answer).status, 200);
  assert.equal((await program.end()).code, 0);
});

test("refuses a word that it does not know", async () => {
  const { code, said } = await new RunningProgram("sevre").end();

  assert.equal(code, 2);
  assert.equal(said, 'The program does not know "sevre". It accepts: serve.\n');
});

test("a wrong setting stops the start, and says why", async () => {
  const settings = `${LOCAL}PORT=0`;
  const ended = await new RunningProgram("serve", settings).end();
  const [line] = ended.lines;

  assert.equal(ended.code, 1);
  assert.equal(ended.said, "PORT is a number from 1 to 65535.\n");
  assert.equal(line?.["event.name"], "exception");
});

test("a wrong setting of the logs is only said", async () => {
  const settings = `${LOCAL}LOG_LEVEL=loud`;
  const ended = await new RunningProgram("serve", settings).end();

  assert.equal(ended.code, 1);
  assert.match(ended.said, LOG_LEVEL);
  assert.deepEqual(ended.lines, []);
});

const TOO_MUCH = {
  "/v1/note-counts": import.meta.resolve(
    "../../witness/faults/body-size/src/main.ts",
  ),
  "/v1/long-pauses/{seconds}": import.meta.resolve(
    "../../witness/faults/route-timeout/src/main.ts",
  ),
};

for (const [address, main] of Object.entries(TOO_MUCH)) {
  test(`a route that asks too much stops the start: ${address}`, async () => {
    const path = fileURLToPath(main);
    const { code, said } = await new RunningProgram("serve", LOCAL, path).end();

    assert.equal(code, 1);
    assert.ok(said.startsWith(address));
  });
}
