import type { Settings } from "../config/settings.ts";
import type { Log } from "../observability/log.ts";
import type { Router } from "../routing/router.ts";

/** What the core gives to the project, once, at the start. */
export interface Kernel {
  readonly route: Router;
  readonly settings: Settings;
  readonly log: Log;
}

/** The function of the project that builds its domains. The tests call it too. */
export type Connect = (kernel: Kernel) => void;
