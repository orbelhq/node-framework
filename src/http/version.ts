import { appendHeaders, type HeaderValues, setHeaders } from '../headers/index.ts';
import type { Middleware } from '../routing/index.ts';

/** When a version of the API was deprecated, and when it stops answering. */
export interface Deprecation {
  readonly since: Date;
  readonly sunset?: Date;
  /** The page that says what to do: `https://example.com/changes/v2`. */
  readonly link?: string;
}

// The page explains the end of the version too, once it has one (RFC 9745 §3, RFC 8594 §6).
function linkHeader({ sunset, link }: Deprecation): HeaderValues {
  if (link === undefined) {
    return {};
  }

  if (!/^https?:\/\/[^\s<>"]+$/.test(link)) {
    throw new TypeError(`"${link}" is not a link: write it https://...`);
  }

  return { Link: `<${link}>; rel="${sunset ? 'deprecation sunset' : 'deprecation'}"` };
}

/** Whether a path names its version: `/v1` or `/v2/users`. */
export function hasVersion(path: string): boolean {
  return /^\/v\d+(\/|$)/.test(path);
}

/** The path of a URL, whose slash at the end counts for nothing. */
export function barePath({ pathname }: URL): string {
  return pathname.replace(/\/$/, '');
}

/** The path that a request asks for: `Accept-Version: 1` stands for the prefix `/v1` of a path that has none. */
export function versionedPath({ headers }: Request, url: URL): string {
  const path = barePath(url);
  const version = String(headers.get('Accept-Version')).replace(/^v/, '');

  return hasVersion(path) || !/^\d+$/.test(version) ? path : `/v${version}${path}`;
}

/** A version of the API. Once deprecated, it announces its end on each of its responses. */
export class Version {
  #headers: HeaderValues = {};
  #link: HeaderValues = {};

  /** Sets the headers `Deprecation` (RFC 9745) and `Sunset` (RFC 8594), and the `Link` to their page. */
  deprecate(end: Deprecation): void {
    const { since, sunset } = end;

    if (sunset !== undefined && sunset < since) {
      throw new RangeError('A version stops answering after the day it is deprecated: sunset comes before since.');
    }

    const deprecation = `@${String(Math.floor(since.getTime() / 1000))}`;

    this.#headers = { Deprecation: deprecation, ...(sunset && { Sunset: sunset.toUTCString() }) };
    this.#link = linkHeader(end);
  }

  /** The middleware of its routes. */
  readonly announce: Middleware = async (_exchange, next) =>
    appendHeaders(setHeaders(await next(), this.#headers), this.#link);
}

/** The versions of an API, by their number. */
export class Versions {
  readonly #byNumber = new Map<number, Version>();

  /** Adds a version. Refuses a number that no path can hold, or that a version has already. */
  add(number: number): Version {
    if (!/^[1-9]\d*$/.test(String(number))) {
      throw new TypeError(`The version ${String(number)} is not a whole number from 1.`);
    }

    if (this.#byNumber.has(number)) {
      throw new TypeError(`The version ${String(number)} is declared twice.`);
    }

    const version = new Version();

    this.#byNumber.set(number, version);

    return version;
  }

  /** Announces the end of a version that was added. */
  deprecate(number: number, deprecation: Deprecation): void {
    const version = this.#byNumber.get(number);

    if (version === undefined) {
      throw new TypeError(`The version ${String(number)} is deprecated before it is declared.`);
    }

    version.deprecate(deprecation);
  }
}
