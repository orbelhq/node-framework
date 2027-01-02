import type { Caller, Log } from "@orbelhq/node-framework";
import { type Remark, remarkInput } from "./remark-input.ts";

const LEVELS = ["debug", "info", "warn", "error"] as const;

export class WriteRemark {
  readonly input = remarkInput;
  readonly #log: Log;

  constructor(log: Log) {
    this.#log = log;
  }

  async run(_caller: Caller, remark: Remark): Promise<void> {
    for (const level of LEVELS) {
      this.#log[level](`remark.${level}`, "Remark written", {
        "remark.text": remark.text,
      });
    }
  }
}
