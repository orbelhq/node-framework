import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { test } from "node:test";

const OUTPUT = join(import.meta.dirname, "../../src/observability/output.ts");

/** Writes far more than a pipe and the output keep, then says what it lost. */
const PROGRAM = `
  import { Output } from ${JSON.stringify(OUTPUT)};
  const output = new Output(process.stdout);
  for (let line = 0; line < 1000; line += 1) {
    output.write("x".repeat(4095) + "\\n");
  }
  process.stderr.write("written\\n");
  await output.close();
  process.stderr.write(String(output.dropped));
  process.exit();
`;

test("a pipe that nobody reads never stops the program", async () => {
  const program = spawn(process.execPath, [
    "--input-type=module-typescript",
    "-e",
    PROGRAM,
  ]);
  const said = await text(program.stderr);

  await once(program, "exit");
  const [written, dropped] = said.split("\n");
  assert.equal(written, "written");
  assert.ok(Number(dropped) > 900 && Number(dropped) < 1_000);
});

test("a reader that leaves never stops the program", async () => {
  const program = spawn(process.execPath, [
    "--input-type=module-typescript",
    "-e",
    PROGRAM,
  ]);
  program.stdout.destroy();

  const [code] = await once(program, "exit");
  assert.equal(code, 0);
});
