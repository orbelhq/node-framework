import { randomUUID } from 'node:crypto';

import { type HeaderValues, setHeaders } from '../headers/index.ts';
import { TrackedRequest } from '../log/index.ts';
import type { Exchange } from '../routing/index.ts';
import { hasSessionCookie } from '../session/index.ts';
import { hasVersion } from './version.ts';

const defaults = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
};

// Nothing else passes: neither a phone number, nor a name, nor a line feed that would forge a line of the log.
const idShape = /^([\dA-F]{32}|[\dA-F]{8}(-[\dA-F]{4}){3}-[\dA-F]{12})$/i;

/** The id of a request: the `X-Request-Id` of the client, a UUID or 32 hexadecimal characters, or a new one. */
export function requestId(given = ''): string {
  return idShape.test(given) ? given : randomUUID();
}

// A version, a trace of 16 bytes, a parent of 8 and the flags. The version is not `ff`, no id is all zeros, and only a
// version after `00` may add something at the end.
const traceShape = /^(?!ff|00-.{53})[\da-f]{2}-(?!0{32})(?<trace>[\da-f]{32})-(?!0{16})[\da-f]{16}-[\da-f]{2}(-|$)/;

/** The id of the trace that a request belongs to, which a valid `traceparent` names (W3C Trace Context). */
export function traceId(traceparent = ''): string | undefined {
  return traceShape.exec(traceparent)?.groups?.['trace'];
}

/** What the lines of the log say of a request, from its method and its headers. */
export function track(method: string, readHeader: (name: string) => string | undefined): TrackedRequest {
  return new TrackedRequest({
    id: requestId(readHeader('x-request-id')),
    trace: traceId(readHeader('traceparent')),
    method,
  });
}

/** What the lines of the log say of a request that has no message of `node:http`. */
export function trackRequest({ method, headers }: Request): TrackedRequest {
  return track(method, (name) => headers.get(name) ?? undefined);
}

function givesSecret({ status, headers }: Response): boolean {
  return status === 401 || headers.has('Set-Cookie');
}

// A request that says who sends it: no shared cache keeps its answer.
function isPersonal({ headers }: Request): boolean {
  return headers.has('Authorization') || hasSessionCookie(headers);
}

function cacheControl(request: Request, response: Response): string {
  if (givesSecret(response)) {
    return 'no-store';
  }

  return isPersonal(request) ? 'private, no-cache' : 'no-cache';
}

// The handler decides for the answer that says it itself, and nothing keeps a secret.
function isKept(response: Response): boolean {
  return [200, 304].includes(response.status) && !response.headers.has('Cache-Control') && !givesSecret(response);
}

/** How long a client uses a `200` of a route, or the one that a `304` stands for, when the route says it. */
export function cacheHeaders(request: Request, response: Response, seconds: number | undefined): HeaderValues {
  if (seconds === undefined || !isKept(response)) {
    return {};
  }

  return { 'Cache-Control': `${isPersonal(request) ? 'private, ' : ''}max-age=${String(seconds)}` };
}

/** Adds the headers that every response has, except those it already set. */
export function addDefaultHeaders({ request, url, id }: Exchange, response: Response): void {
  const values = { ...defaults, 'Cache-Control': cacheControl(request, response), 'X-Request-Id': id };

  const missing = Object.entries(values).filter(([name]) => !response.headers.has(name));

  setHeaders(response, Object.fromEntries(missing));

  // Accept-Version chooses the version of a path that does not name it.
  if (!hasVersion(url.pathname)) {
    response.headers.append('Vary', 'Accept-Version');
  }
}
