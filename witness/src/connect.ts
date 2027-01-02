import type { Kernel } from "@orbelhq/node-framework";
import { failureRoutes } from "./failures/entry-points/failure-routes.ts";
import { WrongFailureQueries } from "./failures/infrastructure/wrong-failure-queries.ts";
import { pauseRoutes } from "./pauses/entry-points/pause-routes.ts";
import { TimedPauseQueries } from "./pauses/infrastructure/timed-pause-queries.ts";
import { remarkRoutes } from "./remarks/entry-points/remark-routes.ts";
import { visitLengthRoutes } from "./visits/entry-points/visit-length-routes.ts";
import { visitRoutes } from "./visits/entry-points/visit-routes.ts";
import { FixedCountryQueries } from "./visits/infrastructure/fixed-country-queries.ts";
import { SentLengthQueries } from "./visits/infrastructure/sent-length-queries.ts";

export function connect({ route, log }: Kernel): void {
  visitRoutes(route, new FixedCountryQueries());
  visitLengthRoutes(route, new SentLengthQueries());
  failureRoutes(route, new WrongFailureQueries());
  pauseRoutes(route, new TimedPauseQueries());
  remarkRoutes(route, log);
}
