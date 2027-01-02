import assert from "node:assert/strict";
import { test } from "node:test";
import { Conflict, Decimal, Invalid, Missing } from "../../src/domain/index.ts";
import { readJsonObject } from "../../src/http/json-body.ts";
import {
  internal,
  invalidInput,
  noRoute,
  notSignedIn,
  problemOf,
} from "../../src/http/refusals.ts";

class WeightNegative extends Invalid {
  constructor() {
    super("A weight is never negative.");
  }
}

class BookAlreadyReturned extends Conflict {
  constructor() {
    super("This book is already back.");
  }
}

class CountryUnknown extends Missing {
  constructor() {
    super("We do not know this country.");
  }
}

function summary(throws: () => unknown): readonly unknown[] {
  try {
    throws();
  } catch (error) {
    const problem = problemOf(error);

    return problem === undefined ? [] : [problem.status, problem.code];
  }

  return ["nothing"];
}

function fail(error: Error): () => never {
  return () => {
    throw error;
  };
}

for (const [name, throws, expected] of [
  ["a wrong value", fail(new WeightNegative()), [422, "weight_negative"]],
  [
    "a state that forbids it",
    fail(new BookAlreadyReturned()),
    [409, "book_already_returned"],
  ],
  ["a missing thing", fail(new CountryUnknown()), [404, "country_unknown"]],
  [
    "a wrong number",
    (): unknown => new Decimal("ten"),
    [422, "invalid_decimal"],
  ],
  [
    "a wrong body",
    (): unknown => readJsonObject(new TextEncoder().encode("{"), 1),
    [400, "invalid_json"],
  ],
  [
    "a body with too many values",
    (): unknown =>
      readJsonObject(new TextEncoder().encode("[".repeat(50_000)), 1),
    [413, "too_large"],
  ],
  ["a refusal of the core", fail(notSignedIn()), [401, "unauthenticated"]],
  ["any other error", fail(new TypeError("A mistake.")), []],
] as const) {
  test(`answers ${name} with ${expected.join(" ") || "nothing"}`, () => {
    assert.deepEqual(summary(throws), expected);
  });
}

const OUT_OF_RANGE = invalidInput([
  {
    field: "guests",
    code: "out_of_range",
    message: "must be between 1 and 50",
    limits: { min: 1, max: 50 },
  },
]).response();

test("writes a refusal as RFC 9457 asks", () => {
  assert.deepEqual(JSON.parse(OUT_OF_RANGE.content), {
    type: "about:blank",
    title: "Unprocessable Content",
    status: 422,
    code: "invalid_input",
    detail: "The request is invalid.",
    errors: [
      {
        field: "guests",
        code: "out_of_range",
        min: 1,
        max: 50,
        message: "must be between 1 and 50",
      },
    ],
  });
});

test("says that it is a refusal, to the caller and to the logs", () => {
  assert.deepEqual(
    [OUT_OF_RANGE.status, [...OUT_OF_RANGE.headers], OUT_OF_RANGE.error],
    [
      422,
      [["Content-Type", "application/problem+json"]],
      { code: "invalid_input", reason: "" },
    ],
  );
});

test("keeps its errors for the faults of an input", () => {
  assert.deepEqual(JSON.parse(internal().response().content), {
    type: "about:blank",
    title: "Internal Server Error",
    status: 500,
    code: "internal",
    detail: "Something went wrong.",
  });
});

test("says which methods an address takes, or that there is no address", () => {
  const taken = noRoute(["GET", "HEAD"]);
  const nothing = noRoute([]);

  assert.deepEqual(
    [taken.status, taken.code, taken.response().headers.get("Allow")],
    [405, "method_not_allowed", "GET, HEAD"],
  );
  assert.deepEqual([nothing.status, nothing.code], [404, "route_not_found"]);
});

test("asks a visitor to sign in", () => {
  const { headers } = notSignedIn().response();

  assert.equal(headers.get("WWW-Authenticate"), "Bearer");
});
