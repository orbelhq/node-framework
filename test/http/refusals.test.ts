import assert from "node:assert/strict";
import { test } from "node:test";
import { Conflict, Decimal, Invalid, Missing } from "../../src/domain/index.ts";
import { readJsonObject } from "../../src/http/json-body.ts";
import { Problem } from "../../src/http/problem.ts";
import {
  internal,
  invalidInput,
  noRoute,
  notSignedIn,
  problemOf,
} from "../../src/http/refusals.ts";
import { NotFound } from "../../src/persistence/not-found.ts";
import { InvalidCursor } from "../../src/persistence/page-cursor.ts";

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

    return problem === undefined
      ? []
      : [problem.status, problem.code, problem.message];
  }

  return ["nothing"];
}

function fail(error: Error): () => never {
  return () => {
    throw error;
  };
}

for (const [name, throws, expected] of [
  [
    "a wrong value",
    fail(new WeightNegative()),
    [422, "weight_negative", "A weight is never negative."],
  ],
  [
    "a state that forbids it",
    fail(new BookAlreadyReturned()),
    [409, "book_already_returned", "This book is already back."],
  ],
  [
    "a missing thing",
    fail(new CountryUnknown()),
    [404, "country_unknown", "We do not know this country."],
  ],
  [
    "a wrong number",
    (): unknown => new Decimal("ten"),
    [
      422,
      "invalid_decimal",
      "A number is written as 12 or 1.5, with a point before its decimals.",
    ],
  ],
  [
    "a wrong body",
    (): unknown => readJsonObject(new TextEncoder().encode("{"), 1),
    [
      400,
      "invalid_json",
      "The body must be one JSON object, in UTF-8, that says each field once and has 64 levels at most.",
    ],
  ],
  [
    "a body with too many values",
    (): unknown =>
      readJsonObject(new TextEncoder().encode("[".repeat(50_000)), 1),
    [413, "too_large", "The body is too large."],
  ],
  [
    "a refusal of the core",
    fail(notSignedIn()),
    [401, "unauthenticated", "Sign in to use this address."],
  ],
  [
    "a thing that was not found",
    fail(new NotFound("purchase_order")),
    [404, "purchase_order_not_found", "This purchase order does not exist."],
  ],
  [
    "a wrong cursor",
    fail(new InvalidCursor()),
    [422, "invalid_cursor", "This cursor does not come from this list."],
  ],
  ["any other error", fail(new TypeError("A mistake.")), []],
] as const) {
  test(`answers ${name} with ${expected.slice(0, 2).join(" ") || "nothing"}`, () => {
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
    [taken.status, taken.code, taken.message],
    [405, "method_not_allowed", "This address does not take this method."],
  );
  assert.equal(taken.response().headers.get("Allow"), "GET, HEAD");
  assert.deepEqual(
    [nothing.status, nothing.code, nothing.message],
    [404, "route_not_found", "No route matches."],
  );
});

test("asks a visitor to sign in", () => {
  const { headers } = notSignedIn().response();

  assert.equal(headers.get("WWW-Authenticate"), "Bearer");
});

test("writes the name of a field that is not a right text", () => {
  const { content } = invalidInput([
    { field: "\ud800", code: "unknown_field", message: "is not known" },
  ]).response();

  assert.ok(content.includes('"field":"\ufffd"'));
});

test("keeps for the logs why it refuses", () => {
  const cause = new Error("The key is old.");
  const problem = new Problem(401, "unauthenticated", "Sign in.", {
    reason: "expired",
    cause,
  });

  assert.equal(problem.response().error?.reason, "expired");
  assert.equal(problem.cause, cause);
});
