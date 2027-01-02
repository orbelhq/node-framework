import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { HiddenFields } from "../../src/observability/hidden-fields.ts";
import type { Level } from "../../src/observability/level.ts";
import { Log } from "../../src/observability/log.ts";
import { Logger } from "../../src/observability/logger.ts";
import { Output } from "../../src/observability/output.ts";

export type Line = Readonly<Record<string, unknown>>;

/** A program whose logs are kept, so that a test reads them. */
export class WrittenLogs {
  readonly #texts: string[] = [];
  readonly logger: Logger;
  readonly log: Log;

  constructor(lowest: Level = "info", hiddenFields = "") {
    const stream = new Writable({
      write: (chunk: Buffer, _encoding, done): void => {
        this.#texts.push(chunk.toString());
        done();
      },
    });
    const service = { name: "shop", version: "1.4.0", environment: "test" };

    this.logger = new Logger(new Output(stream), service, lowest);
    this.log = new Log(this.logger, new HiddenFields(hiddenFields));
  }

  all(): readonly Line[] {
    return this.#texts.map(readLine);
  }

  only(): Line {
    const [line, ...others] = this.all();

    assert.ok(line !== undefined);
    assert.equal(others.length, 0);

    return line;
  }
}

export function readLine(text: string): Line {
  const line: unknown = JSON.parse(text);

  assert.ok(isLine(line));

  return line;
}

function isLine(value: unknown): value is Line {
  return typeof value === "object" && value !== null;
}
