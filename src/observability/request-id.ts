import { randomBytes } from "node:crypto";

const SAFE = /^[A-Za-z0-9._-]{1,64}$/;

/** The one that the caller sent, unless it could harm a log. */
export function requestId(received: string): string {
  return SAFE.test(received) ? received : randomBytes(16).toString("hex");
}
