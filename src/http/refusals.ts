import { InvalidDecimal } from "../domain/decimal-error.ts";
import { Conflict, Invalid, Missing } from "../domain/domain-error.ts";
import { NotFound } from "../persistence/not-found.ts";
import { InvalidCursor } from "../persistence/page-cursor.ts";
import type { Fault } from "../validation/faults.ts";
import { WrongJson } from "./json-body.ts";
import { TooManyValues } from "./json-size.ts";
import { Problem } from "./problem.ts";

export function invalidInput(faults: readonly Fault[]): Problem {
  return new Problem(422, "invalid_input", "The request is invalid.", {
    faults,
  });
}

export function tooLarge(): Problem {
  return new Problem(413, "too_large", "The body is too large.");
}

export function unfinishedBody(cause: unknown): Problem {
  return new Problem(400, "invalid_json", "The body stopped before its end.", {
    cause,
  });
}

/** One sentence for all the reasons: a stranger learns nothing. */
export function notSignedIn(): Problem {
  return new Problem(401, "unauthenticated", "Sign in to use this address.", {
    headers: new Map([["WWW-Authenticate", "Bearer"]]),
  });
}

/** @param methods the ones that this address takes */
export function noRoute(methods: readonly string[]): Problem {
  return methods.length === 0
    ? new Problem(404, "route_not_found", "No route matches.")
    : new Problem(
        405,
        "method_not_allowed",
        "This address does not take this method.",
        { headers: new Map([["Allow", methods.join(", ")]]) },
      );
}

/** Nothing when nobody expected this error. */
export function problemOf(error: unknown): Problem | undefined {
  if (error instanceof Problem) {
    return error;
  }

  return ofTheBusiness(error) ?? ofTheBody(error) ?? ofTheDatabase(error);
}

/** Nobody learns what went wrong: the logs say it. */
export function internal(): Problem {
  return new Problem(500, "internal", "Something went wrong.");
}

function ofTheBusiness(error: unknown): Problem | undefined {
  if (error instanceof Missing) {
    return new Problem(404, error.code, error.message);
  }

  if (error instanceof Conflict) {
    return new Problem(409, error.code, error.message);
  }

  if (error instanceof Invalid) {
    return new Problem(422, error.code, error.message);
  }

  return error instanceof InvalidDecimal
    ? new Problem(422, "invalid_decimal", error.message)
    : undefined;
}

function ofTheBody(error: unknown): Problem | undefined {
  if (error instanceof WrongJson) {
    return new Problem(400, "invalid_json", error.message, { cause: error });
  }

  return error instanceof TooManyValues ? tooLarge() : undefined;
}

function ofTheDatabase(error: unknown): Problem | undefined {
  if (error instanceof NotFound) {
    return new Problem(404, error.code, error.message);
  }

  return error instanceof InvalidCursor
    ? new Problem(422, "invalid_cursor", error.message)
    : undefined;
}
