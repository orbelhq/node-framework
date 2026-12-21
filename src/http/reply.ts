import type { z } from 'zod';

import { Page } from '../database/index.ts';
import type { HeaderValues } from '../headers/index.ts';
import type { Problem } from '../problem/index.ts';
import { type AnyContext, Reply, type Route, successStatus } from '../routing/index.ts';
import { entityTag, matchesWeakly } from './etag.ts';

/** The JSON of a success: the value in `data`, and the position of a page in `meta`. */
export function envelope(output: Pick<z.ZodType, 'parse'>, value: unknown): string {
  return JSON.stringify({ data: output.parse(value), ...(value instanceof Page && { meta: value.meta }) });
}

function jsonHeaders(type: string, body: string, more: HeaderValues = {}): HeaderValues {
  return { 'Content-Type': type, 'Content-Length': String(Buffer.byteLength(body)), ...more };
}

/** The response of a problem, as `application/problem+json` (RFC 9457). */
export function problemResponse(problem: Problem): Response {
  const body = JSON.stringify(problem.document());

  return new Response(body, {
    status: problem.status,
    headers: jsonHeaders('application/problem+json', body, problem.headers),
  });
}

/** A JSON response. */
export function jsonResponse(body: string, { status, headers }: Reply<unknown>['init']): Response {
  return new Response(body, { status, headers: jsonHeaders('application/json', body, headers) });
}

// A client that sends back the ETag of what it holds gets a 304 without the body when nothing changed.
function cachedResponse(context: AnyContext, body: string, init: Reply<unknown>['init']): Response {
  const tag = entityTag(body);

  if (matchesWeakly(context.request.headers.get('If-None-Match'), tag)) {
    return new Response(null, { status: 304, headers: { ETag: tag } });
  }

  return jsonResponse(body, { ...init, headers: { ETag: tag, ...init.headers } });
}

function toReply(route: Route, answer: unknown): Reply<unknown> {
  return answer instanceof Reply ? answer : new Reply(answer, { status: successStatus(route) });
}

function isCacheable({ method }: Route, { status }: Reply<unknown>['init']): boolean {
  return method === 'GET' && status === 200;
}

function writeReply(route: Route, context: AnyContext, { value, init }: Reply<unknown>): Response {
  const { returns } = route.contract;

  if (returns === undefined) {
    return new Response(null, init);
  }

  const body = envelope(returns, value);

  return isCacheable(route, init) ? cachedResponse(context, body, init) : jsonResponse(body, init);
}

/** The response of what a handler returned. A `Response` is copied, as its headers may be read-only. */
export function toResponse(route: Route, context: AnyContext, answer: unknown): Response {
  return answer instanceof Response
    ? new Response(answer.body, answer)
    : writeReply(route, context, toReply(route, answer));
}
