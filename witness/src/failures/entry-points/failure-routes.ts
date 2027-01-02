import type { Router } from "@orbelhq/node-framework";
import { Fail } from "../application/fail.ts";
import {
  type FailureQueries,
  failureQueries,
} from "../application/failure-queries.ts";

export function failureRoutes(route: Router, queries: FailureQueries): void {
  route.post("/v1/failures", new Fail(), 204).public();
  route
    .get("/v1/unwritable-answers", failureQueries.getUnwritableAnswer, queries)
    .public();
}
