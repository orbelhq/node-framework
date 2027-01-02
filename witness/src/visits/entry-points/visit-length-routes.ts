import type { Router } from "@orbelhq/node-framework";
import { ChooseLength } from "../application/choose-length.ts";
import {
  type VisitLengthQueries,
  visitLengthQueries,
} from "../application/visit-length-queries.ts";

export function visitLengthRoutes(
  route: Router,
  lengths: VisitLengthQueries,
): void {
  route
    .get("/v1/visit-lengths", visitLengthQueries.getLength, lengths)
    .public();
  route.post("/v1/visit-lengths", new ChooseLength(), 200).public();
}
