import { randomUUID } from 'node:crypto';

import { setHeaders } from '../headers/index.ts';
import type { Exchange } from '../routing/index.ts';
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

function givesSecret({ status, headers }: Response): boolean {
  return status === 401 || headers.has('Set-Cookie');
}

function cacheControl(request: Request, response: Response): string {
  if (givesSecret(response)) {
    return 'no-store';
  }

  return request.headers.has('Authorization') ? 'private, no-cache' : 'no-cache';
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
