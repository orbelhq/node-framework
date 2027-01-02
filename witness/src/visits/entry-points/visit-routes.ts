import type { Router } from "@orbelhq/node-framework";
import { CountNotes } from "../application/count-notes.ts";
import {
  type CountryQueries,
  countryQueries,
} from "../application/country-queries.ts";
import { PlanVisit } from "../application/plan-visit.ts";

export function visitRoutes(route: Router, countries: CountryQueries): void {
  route.post("/v1/visits", new PlanVisit(), 201).public();
  route
    .get("/v1/countries/{countryCode}", countryQueries.getCountry, countries)
    .public();
  route.post("/v1/note-counts", new CountNotes()).public().maxBody("5 MB");
}
