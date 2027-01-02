import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { Output } from "../../src/observability/output.ts";

const LINE = `${"x".repeat(4_095)}\n`;
const LINES_THAT_FIT = 64;

/** A pipe that nobody reads yet. Node.js gives it together what waits. */
class SlowReader extends Writable {
  readonly #received: string[][] = [];
  readonly #next: ((error?: Error) => void)[] = [];
  #isReading: boolean;

  constructor() {
    super();
    this.#isReading = false;
  }

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.#receive([chunk], done);
  }

  override _writev(
    chunks: { chunk: Buffer }[],
    done: (error?: Error) => void,
  ): void {
    this.#receive(
      chunks.map(({ chunk }) => chunk),
      done,
    );
  }

  read(): void {
    this.#isReading = true;

    for (const done of this.#next.splice(0)) {
      done();
    }
  }

  readOne(): void {
    this.#next.shift()?.();
  }

  leave(): void {
    for (const done of this.#next.splice(0)) {
      done(new Error("EPIPE"));
    }
  }

  writes(): readonly (readonly string[])[] {
    return this.#received;
  }

  text(): string {
    return this.#received.flat().join("");
  }

  #receive(chunks: readonly Buffer[], done: (error?: Error) => void): void {
    this.#received.push(chunks.map(String));

    if (this.#isReading) {
      done();
    } else {
      this.#next.push(done);
    }
  }
}

function writeTimes(output: Output, times: number): void {
  for (let line = 0; line < times; line += 1) {
    output.write(LINE);
  }
}

test("keeps the lines that nobody reads yet", async () => {
  const reader = new SlowReader();
  const output = new Output(reader);

  writeTimes(output, LINES_THAT_FIT);
  reader.read();
  await output.close();

  assert.equal(reader.text(), LINE.repeat(LINES_THAT_FIT));
  assert.equal(output.dropped, 0);
});

test("writes each line alone, so that two programs can share a pipe", async () => {
  const reader = new SlowReader();
  const output = new Output(reader);

  writeTimes(output, 3);
  reader.read();
  await output.close();

  assert.deepEqual(reader.writes(), [[LINE], [LINE], [LINE]]);
});

test("loses and counts the lines that do not fit, in bytes", async () => {
  const reader = new SlowReader();
  const output = new Output(reader);

  writeTimes(output, LINES_THAT_FIT - 1);
  output.write("é".repeat(2_049));
  output.write("x".repeat(4_097));
  output.write(LINE);
  output.write("x");
  reader.read();
  await output.close();

  assert.equal(output.dropped, 3);
  assert.equal(reader.text(), LINE.repeat(LINES_THAT_FIT));
});

test("goes on when the reader has left", async () => {
  const gone = new Writable({
    write(_chunk, _encoding, done): void {
      done(new Error("EPIPE"));
    },
  });
  const output = new Output(gone);

  writeTimes(output, 2);
  await output.close();

  assert.equal(output.dropped, 2);
});

test("stops waiting, when it closes, for a reader that never comes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reader = new SlowReader();
  const output = new Output(reader);
  writeTimes(output, 3);

  const closed = output.close();
  t.mock.timers.tick(1_000);
  await closed;
  reader.leave();

  assert.equal(output.dropped, 3);
});

test("waits for every line, each time that it is closed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reader = new SlowReader();
  const output = new Output(reader);
  writeTimes(output, 2);

  const closed = Promise.all([output.close(), output.close()]);
  reader.readOne();
  await setImmediate();
  reader.readOne();
  await closed;

  assert.equal(output.dropped, 0);
});

test("counts a line that comes after the end as lost", async () => {
  const reader = new SlowReader();
  const output = new Output(reader);
  reader.read();

  await output.close();
  output.write(LINE);

  assert.equal(reader.text(), "");
  assert.equal(output.dropped, 1);
});

test("leaves no timer that would hold the program after the end", async () => {
  const reader = new SlowReader();
  const output = new Output(reader);
  const before = process.getActiveResourcesInfo();

  writeTimes(output, 1);
  const closed = output.close();
  reader.read();
  await closed;

  assert.deepEqual(process.getActiveResourcesInfo(), before);
});
