import { Problem } from "./problem.ts";

/** The most precise one decides: `application/json;q=0, *\/*` refuses JSON. */
const RANGES = ["application/json", "application/*", "*/*"];

/** @param header what the caller accepts, empty for anything */
export function checkAccept(header: string): void {
  if (header.trim() === "") {
    return;
  }

  const weights = new Map(header.toLowerCase().split(",").map(weighed));
  const weight = RANGES.map((range) => weights.get(range)).find(
    (one) => one !== undefined,
  );

  if (!((weight ?? 0) > 0)) {
    throw new Problem(
      406,
      "not_acceptable",
      "The API answers in application/json.",
    );
  }
}

function weighed(written: string): readonly [string, number] {
  const [range = "", ...parameters] = written
    .split(";")
    .map((part) => part.trim());
  const weight = parameters.find((one) => one.startsWith("q="));

  return [range, weight === undefined ? 1 : Number(weight.slice(2))];
}
