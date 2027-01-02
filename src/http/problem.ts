import type { Fault } from "../validation/faults.ts";
import type { OutgoingResponse } from "./outgoing-response.ts";

/** With the type `about:blank`, the title is the one of RFC 9110. */
const TITLES = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  409: "Conflict",
  412: "Precondition Failed",
  413: "Content Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  428: "Precondition Required",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
} as const;

interface Details {
  readonly faults?: readonly Fault[];
  readonly headers?: ReadonlyMap<string, string>;
  /** What only the logs say. */
  readonly reason?: string;
  readonly cause?: unknown;
}

/** A refusal, as RFC 9457 writes it. A program reads its code. */
export class Problem extends Error {
  readonly status: keyof typeof TITLES;
  readonly code: string;
  readonly #details: Details;

  constructor(
    status: keyof typeof TITLES,
    code: string,
    sentence: string,
    details: Details = {},
  ) {
    super(sentence, { cause: details.cause });
    this.status = status;
    this.code = code;
    this.#details = details;
  }

  response(): OutgoingResponse {
    const { faults = [], headers = new Map(), reason = "" } = this.#details;
    const content = {
      type: "about:blank",
      title: TITLES[this.status],
      status: this.status,
      code: this.code,
      detail: this.message,
      ...(faults.length > 0 && { errors: faults.map(written) }),
    };

    return {
      status: this.status,
      content: JSON.stringify(content),
      headers: new Map([
        ["Content-Type", "application/problem+json"],
        ...headers,
      ]),
      error: { code: this.code, reason },
    };
  }
}

/** The name of an unknown field comes from the caller. */
function written({ field, code, message, limits }: Fault): object {
  return { field: field.toWellFormed(), code, ...limits, message };
}
