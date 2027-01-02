import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { type Line, readLine } from "./lines.ts";

const SRC = join(import.meta.dirname, "../../src/observability");

/** What nobody deals with belongs to the whole process, so each has its own. */
async function runProgram(
  code: string,
): Promise<readonly [lines: readonly Line[], code: unknown, said: string]> {
  const start = `
    import { logProcessEvents } from ${JSON.stringify(`${SRC}/process-events.ts`)};
    import { Logger } from ${JSON.stringify(`${SRC}/logger.ts`)};
    import { Output } from ${JSON.stringify(`${SRC}/output.ts`)};
    const service = { name: "shop", version: "1", environment: "test" };
    logProcessEvents(new Logger(new Output(process.stdout), service, "info"));
  `;
  const program = spawn(process.execPath, [
    "--input-type=module-typescript",
    "-e",
    start + code,
  ]);
  const ended = once(program, "exit");
  const [logs, said] = await Promise.all([
    text(program.stdout),
    text(program.stderr),
  ]);
  const [exitCode] = await ended;

  return [logs.trim().split("\n").map(readLine), exitCode, said];
}

test("the console and a warning become lines of logs", async () => {
  const [lines, code, said] = await runProgram(`
    console.warn("From the console");
    process.emitWarning("From Node.js");
  `);

  assert.deepEqual(
    lines.map((line) => [line["event.name"], line.message]),
    [
      ["library.message", "From the console"],
      ["library.message", "From Node.js"],
    ],
  );
  assert.equal(code, 0);
  assert.equal(said, "");
});

test("a promise that nobody awaits does not stop the program", async () => {
  const [[exception, after], code] = await runProgram(`
    Promise.reject(new Error("Nobody awaits"));
    setTimeout(() => console.warn("Still there"), 50);
  `);

  assert.equal(exception?.["exception.message"], "Nobody awaits");
  assert.equal(after?.message, "Still there");
  assert.equal(code, 0);
});

test("an error that nobody catches stops the program", async () => {
  const [[exception], code] = await runProgram(`
    setTimeout(() => { throw new Error("Nobody catches"); });
    setInterval(() => undefined, 1_000);
  `);

  assert.equal(exception?.["exception.message"], "Nobody catches");
  assert.equal(code, 1);
});

test("a deep error shows all its calls", async () => {
  const [[exception]] = await runProgram(`
    const fail = (calls) => {
      if (calls === 0) throw new Error("Deep");
      fail(calls - 1);
    };
    setTimeout(() => fail(19));
  `);
  const calls = String(exception?.["exception.stacktrace"]).split("\n");

  assert.equal(calls.filter((call) => call.startsWith("fail ")).length, 20);
});
