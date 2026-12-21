import { setHeaders } from '../headers/index.ts';
import type { Middleware } from '../routing/index.ts';

/** When a version of the API was deprecated, and when it stops answering. */
export interface Deprecation {
  readonly since: Date;
  readonly sunset?: Date;
}

/** Whether a path names its version: `/v1` or `/v2/users`. */
export function hasVersion(path: string): boolean {
  return /^\/v\d+(\/|$)/.test(path);
}

/** The path that a request asks for: `Accept-Version: 1` stands for the prefix `/v1` of a path that has none. */
export function versionedPath({ headers }: Request, { pathname }: URL): string {
  const path = pathname.replace(/\/$/, '');
  const version = String(headers.get('Accept-Version')).replace(/^v/, '');

  return hasVersion(path) || !/^\d+$/.test(version) ? path : `/v${version}${path}`;
}

/** Announces the end of a version on each of its responses: `Deprecation` (RFC 9745) and `Sunset` (RFC 8594). */
export function announce({ since, sunset }: Deprecation): Middleware {
  const deprecation = `@${String(Math.floor(since.getTime() / 1000))}`;
  const headers = { Deprecation: deprecation, ...(sunset && { Sunset: sunset.toUTCString() }) };

  return async (_exchange, next) => setHeaders(await next(), headers);
}
