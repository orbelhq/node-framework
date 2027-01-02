import type { Router } from "@orbelhq/node-framework";
import {
  type PauseQueries,
  pauseQueries,
} from "../application/pause-queries.ts";

export function pauseRoutes(route: Router, queries: PauseQueries): void {
  route.get("/v1/pauses/{seconds}", pauseQueries.getPause, queries).public();
  route
    .get("/v1/long-pauses/{seconds}", pauseQueries.getPause, queries)
    .public()
    .timeout("40 seconds");
}
