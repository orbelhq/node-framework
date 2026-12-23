import { randomUUID } from 'node:crypto';

import type { Config } from '../config/index.ts';
import { type HeaderValues, setHeaders } from '../headers/index.ts';
import type { Exchange } from '../routing/index.ts';
import { hasSessionCookie } from '../session/index.ts';
import { hasVersion } from './version.ts';

const defaults = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
};

/** The id of a request: the `X-Request-Id` of the client when it is safe in a log and a header, or a new one. */
export function requestId(headers: Headers): string {
  const given = headers.get('X-Request-Id') ?? '';

  return /^[\w.-]{1,64}$/.test(given) ? given : randomUUID();
}

// A version, a trace of 16 bytes, a parent of 8 and the flags. The version is not `ff`, no id is all zeros, and only a
// version after `00` may add something at the end.
const traceShape = /^(?!ff|00-.{53})[\da-f]{2}-(?!0{32})(?<trace>[\da-f]{32})-(?!0{16})[\da-f]{16}-[\da-f]{2}(-|$)/;

/** The id of the trace that a request belongs to, which a valid `traceparent` names (W3C Trace Context). */
export function traceId(headers: Headers): string | undefined {
  return traceShape.exec(headers.get('traceparent') ?? '')?.groups?.['trace'];
}

/** A request, with what its headers say of it, sent by this IP address. */
export function receive(request: Request, address: string): Exchange {
  const { url, headers } = request;

  return { request, url: new URL(url), id: requestId(headers), address, trace: traceId(headers) };
}

/** What every line of the log of a request carries. */
export function logIds({ id, trace }: Exchange): Readonly<Record<string, string>> {
  return { request_id: id, ...(trace !== undefined && { trace_id: trace }) };
}

/** Writes the line that each request which reaches the application has in the log. */
export function logAnswer(
  { logger, accessLevel }: Config,
  exchange: Exchange,
  answer: { readonly status: number; readonly milliseconds: number },
): void {
  const { request, url } = exchange;

  logger[accessLevel]('request', { method: request.method, path: url.pathname, ...answer, ...logIds(exchange) });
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
