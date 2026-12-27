import { BrokenRule, PreconditionFailed, PreconditionRequired } from '../problem/index.ts';
import type { Precondition, Route } from '../routing/index.ts';
import { checkTag, expectedVersion, shownTag, versionTag } from './etag.ts';
import { envelope } from './reply.ts';

/** The precondition of a request, which remembers whether the handler compared it. */
export class SentPrecondition implements Precondition {
  readonly #headers: Headers;
  #isCompared = false;

  constructor(headers: Headers) {
    this.#headers = headers;
  }

  // The tag of a row is the one that a GET of it sent, so it is written the same way.
  readonly on: Precondition['on'] = (output) => (stored) => {
    this.#check(shownTag(output, stored, envelope(output, stored)));
  };

  readonly version: Precondition['version'] = (version) => {
    this.#check(versionTag(version));
  };

  readonly expected: Precondition['expected'] = (read) => {
    this.#isCompared = true;

    return expectedVersion(this.#headers.get('If-Match'), read);
  };

  #check(tag: string): void {
    this.#isCompared = true;
    checkTag(this.#headers, tag);
  }

  /** Throws when `If-Match` was sent and nothing compared it: its client would believe that nobody changed the row. */
  checkCompared(): void {
    if (this.#headers.has('If-Match') && !this.#isCompared) {
      throw new BrokenRule('The route takes a precondition, but its handler never compared If-Match.');
    }
  }
}

// The client would believe that its condition was checked: `If-None-Match: *` asks not to write over a resource.
function refuseUnchecked({ headers }: Request): void {
  const sent = ['If-Match', 'If-None-Match'].find((name) => headers.has(name));

  if (sent !== undefined) {
    throw new PreconditionFailed(`This route does not check ${sent}: send the request without it.`);
  }
}

function refuseWithoutVersion({ headers }: Request): void {
  if (!headers.has('If-Match')) {
    throw new PreconditionRequired('Send If-Match with the ETag that a GET of the resource gives.');
  }
}

// What a write refuses before its input is read, by what its contract says of the precondition.
const refusals = { none: refuseUnchecked, optional: () => undefined, required: refuseWithoutVersion };

/**
 * The precondition that the handler of a route checks. A write that checks none refuses `If-Match` and `If-None-Match`
 * with a `412`.
 */
export function readPrecondition(
  { method, contract: { precondition } }: Omit<Route, 'handle'>,
  request: Request,
): SentPrecondition | undefined {
  if (method !== 'GET') {
    refusals[precondition ?? 'none'](request);
  }

  return precondition && new SentPrecondition(request.headers);
}
