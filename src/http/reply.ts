import { z } from 'zod';

import { Page } from '../data/index.ts';
import { type HeaderValues, setHeaders } from '../headers/index.ts';
import { BrokenRule, Problem } from '../problem/index.ts';
import {
  Accepted,
  type AnyContext,
  Created,
  namesVersion,
  type Output,
  type Progress,
  Reply,
  type Route,
  successStatus,
} from '../routing/index.ts';
import { matchesWeakly, shownTag } from './etag.ts';
import { cacheHeaders } from './headers.ts';
import { versionedPath } from './version.ts';

function parseAnswer(output: Pick<z.ZodType, 'parse'>, value: unknown): unknown {
  try {
    return output.parse(value);
  } catch (error) {
    throw error instanceof z.ZodError
      ? new BrokenRule(`The answer does not follow the schema of its route: ${error.message}`, { cause: error })
      : error;
  }
}

/** The JSON of a success: the value in `data`, and the position of a page in `meta`. */
export function envelope(output: Pick<z.ZodType, 'parse'>, value: unknown): string {
  return JSON.stringify({ data: parseAnswer(output, value), ...(value instanceof Page && { meta: value.meta }) });
}

// A name that is given twice in two cases is one header, whose value is the given one.
function jsonHeaders(type: string, body: string, given?: HeaderValues): Headers {
  const headers = new Headers({ 'Content-Type': type, 'Content-Length': String(Buffer.byteLength(body)) });

  for (const [name, value] of Object.entries(given ?? {})) {
    headers.set(name, value);
  }

  return headers;
}

/**
 * The response of a problem, as `application/problem+json` (RFC 9457). Its `instance` names the request by its id, that
 * the log has too. A `401` always has a challenge (RFC 9110).
 */
export function problemResponse(problem: Problem, id?: string): Response {
  const { instance = id && `urn:orbel:request:${id}`, ...document } = problem.document();
  const body = JSON.stringify({ ...document, instance });
  const headers = jsonHeaders('application/problem+json', body, problem.headers);

  if (problem.status === 401 && !headers.has('WWW-Authenticate')) {
    headers.set('WWW-Authenticate', 'Bearer');
  }

  return new Response(body, { status: problem.status, headers: [...headers] });
}

/** A JSON response. */
export function jsonResponse(body: string, { status, headers }: Reply<unknown>['init']): Response {
  return new Response(body, { status, headers: [...jsonHeaders('application/json', body, headers)] });
}

// The path of a resource that a request of `/v1/users` created: `/v1/users/7`, unless the handler gives another one.
// It names the version that the request asked for with a header: a client follows it alone.
function locationOf({ request, url }: AnyContext, place: Created<unknown>['place']): string {
  return typeof place === 'object' ? place.location : `${versionedPath(request, url)}/${encodeURIComponent(place)}`;
}

function progressHeaders({ location, retryAfter }: Progress): HeaderValues {
  return {
    ...(location !== undefined && { Location: location }),
    ...(retryAfter !== undefined && { 'Retry-After': String(Math.ceil(retryAfter)) }),
  };
}

function toReply(route: Route, context: AnyContext, answer: unknown): Reply<unknown> {
  if (answer instanceof Created) {
    return new Reply(answer.value, { status: 201, headers: { Location: locationOf(context, answer.place) } });
  }

  if (answer instanceof Accepted) {
    return new Reply(answer.value, { status: 202, headers: progressHeaders(answer.progress) });
  }

  return answer instanceof Reply ? answer : new Reply(answer, { status: successStatus(route) });
}

// A tag that the handler gives itself stays.
function withTag(response: Response, tag: string): Response {
  return response.headers.has('ETag') ? response : setHeaders(response, { ETag: tag });
}

// What a cache keeps of the 200 comes with the 304, without the type and the length of a body (RFC 9110 §15.4.5).
function notModified({ headers: shown }: Response): Response {
  const headers = new Headers(shown);

  headers.delete('Content-Type');
  headers.delete('Content-Length');

  return new Response(null, { status: 304, headers: [...headers] });
}

// The writes whose success shows the resource of their path.
const changes: ReadonlySet<string> = new Set(['PUT', 'PATCH']);

// A resource of another site has no tag here.
function onThisSite(location: string, url: URL): URL | undefined {
  const place = URL.parse(location, url.href);

  return place?.origin === url.origin ? place : undefined;
}

function urlCreated(url: URL, { status, headers }: Reply<unknown>['init']): URL | undefined {
  return status === 201 ? onThisSite(headers?.['Location'] ?? '', url) : undefined;
}

/** Finds the `GET` route that a request would reach at a URL. */
export type FindRead = (request: Request, url: URL) => Route | undefined;

/** Writes what the handler of a route returned, with the `ETag` of the resource that it shows (RFC 9110 §8.8.3). */
export class ReplyWriter {
  readonly #route: Route;
  readonly #findRead: FindRead;

  constructor(route: Route, findRead: FindRead) {
    this.#route = route;
    this.#findRead = findRead;
  }

  /** The response of an answer. A `Response` is copied, as its headers may be read-only. */
  write(context: AnyContext, answer: unknown): Response {
    const response =
      answer instanceof Response
        ? new Response(answer.body, answer)
        : this.#writeReply(context, toReply(this.#route, context, answer));

    return setHeaders(response, cacheHeaders(context.request, response, this.#route.contract.cache));
  }

  #writeReply(context: AnyContext, reply: Reply<unknown>): Response {
    const { returns } = this.#route.contract;

    if (returns === undefined) {
      return new Response(null, reply.init);
    }

    const body = envelope(returns, reply.value);
    const response = jsonResponse(body, reply.init);

    return this.#hasTag(returns, context, reply.init)
      ? this.#revalidated(context, withTag(response, shownTag(returns, reply.value, body)))
      : response;
  }

  // A client that sends back the tag of what it holds gets a 304 without the body when nothing changed.
  #revalidated({ request }: AnyContext, response: Response): Response {
    const tag = String(response.headers.get('ETag'));

    return this.#route.method === 'GET' && matchesWeakly(request.headers.get('If-None-Match'), tag)
      ? notModified(response)
      : response;
  }

  // Whether the next If-Match can name the tag of a success: it shows what a GET of the resource does, or its version.
  #hasTag(returns: Output<unknown>, { request, url }: AnyContext, init: Reply<unknown>['init']): boolean {
    if (this.#route.method === 'GET') {
      return init.status === 200;
    }

    const shown = this.#urlShown(url, init);
    const isRead = shown !== undefined && this.#findRead(request, shown)?.contract.returns === returns;

    return isRead || namesVersion(this.#route, init.status);
  }

  // Where the resource of a success is. The answer of an action or of a DELETE is no representation of its path.
  #urlShown(url: URL, init: Reply<unknown>['init']): URL | undefined {
    return init.status === 200 && changes.has(this.#route.method) ? url : urlCreated(url, init);
  }
}

/**
 * The methods of a path, that has no such route: `OPTIONS` lists them, and a `405` does to any other method. A path
 * with a `PATCH` also names the type that it takes (RFC 5789 §3.1).
 */
export function answerUnrouted(method: string, methods: readonly string[], patchType?: string): Response {
  const head = methods.includes('GET') ? ['HEAD'] : [];
  const headers = {
    Allow: [...methods, ...head, 'OPTIONS'].sort().join(', '),
    ...(patchType !== undefined && { 'Accept-Patch': patchType }),
  };

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  throw new Problem(405, `The path does not answer ${method}.`, { headers });
}

/** A document of the framework itself, such as `/openapi.json`, that no cache keeps. */
export function uncached(document: unknown): Response {
  return jsonResponse(JSON.stringify(document), { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
