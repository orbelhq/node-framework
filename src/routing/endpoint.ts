import { MAX_PAGE } from "../application/page-request.ts";
import type { Call } from "./call.ts";

const USUAL_BODY = 2 ** 20;
/** P5: for the work, then for the answer to leave. */
export const USUAL_SECONDS = 30;

export type Method = "GET" | "POST" | "PATCH" | "DELETE";

export type SuccessStatus = 200 | 201 | 202 | 204;

/** An address, with all that its route says. */
export interface Endpoint {
  readonly method: Method;
  readonly path: string;
  readonly status: SuccessStatus;
  readonly isRead: boolean;
  readonly call: Call;
  readonly conditions: Conditions;
}

/** What the words after an address change. */
export class Conditions {
  access: "public" | "signed-in" = "signed-in";
  maxBytes = USUAL_BODY;
  maxPage = MAX_PAGE;
  seconds = USUAL_SECONDS;
  /** The field of the view that says its version. */
  etag: string | undefined = undefined;
  /** The name of the header, by field. */
  readonly headers = new Map<string, string>();
}

/** `POST /v1/orders`, for an error. */
export function addressOf({ method, path }: Endpoint): string {
  return `${method} ${path}`;
}
