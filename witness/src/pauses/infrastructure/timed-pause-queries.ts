import { setTimeout as wait } from "node:timers/promises";
import type { Caller } from "@orbelhq/node-framework";
import type {
  PauseQueries,
  PauseView,
  Seconds,
} from "../application/pause-queries.ts";

export class TimedPauseQueries implements PauseQueries {
  async getPause(_caller: Caller, seconds: Seconds): Promise<PauseView> {
    await wait(seconds.milliseconds);

    return { seconds: Number(seconds.value) };
  }
}
