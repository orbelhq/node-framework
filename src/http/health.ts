import type { OutgoingResponse } from "./outgoing-response.ts";
import { Problem } from "./problem.ts";

const HEALTHY: OutgoingResponse = {
  status: 204,
  content: "",
  headers: new Map(),
};

const STOPPING = new Problem(
  503,
  "service_unavailable",
  "The program stops.",
).response();

/** Two addresses for who watches the program, before any route (P10). */
export class Health {
  #ready = HEALTHY;

  /** From now on, the machine in front sends its requests elsewhere (P11). */
  stop(): void {
    this.#ready = STOPPING;
  }

  /** Nothing for any other address. */
  answer(path: string): OutgoingResponse | undefined {
    if (path === "/health/live") {
      return HEALTHY;
    }

    return path === "/health/ready" ? this.#ready : undefined;
  }
}
