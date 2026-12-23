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

/** A version of the API. Once deprecated, it announces its end on each of its responses. */
export class Version {
  #headers: Readonly<Record<string, string>> = {};

  /** Sets the headers `Deprecation` (RFC 9745) and `Sunset` (RFC 8594). */
  deprecate({ since, sunset }: Deprecation): void {
    if (sunset !== undefined && sunset < since) {
      throw new RangeError('A version stops answering after the day it is deprecated: sunset comes before since.');
    }

    const deprecation = `@${String(Math.floor(since.getTime() / 1000))}`;

    this.#headers = { Deprecation: deprecation, ...(sunset && { Sunset: sunset.toUTCString() }) };
  }

  /** The middleware of its routes. */
  readonly announce: Middleware = async (_exchange, next) => setHeaders(await next(), this.#headers);
}
