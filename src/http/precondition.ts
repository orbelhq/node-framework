import { Problem } from '../problem/index.ts';
import type { Precondition, Route } from '../routing/index.ts';
import { checkTag, shownTag, versionTag } from './etag.ts';
import { envelope } from './reply.ts';

// The tag of a row is the one that a GET of it sent, so it is written the same way.
function preconditionOf({ headers }: Request): Precondition {
  return {
    on: (output) => (stored) => {
      checkTag(headers, shownTag(output, stored, envelope(output, stored)));
    },
    version: (version) => {
      checkTag(headers, versionTag(version));
    },
  };
}

// The client would believe that its condition was checked: `If-None-Match: *` asks not to write over a resource.
function refuseUnchecked({ headers }: Request): void {
  const sent = ['If-Match', 'If-None-Match'].find((name) => headers.has(name));

  if (sent !== undefined) {
    throw new Problem(412, `This route does not check ${sent}: send the request without it.`);
  }
}

function refuseWithoutVersion({ headers }: Request): void {
  if (!headers.has('If-Match')) {
    throw new Problem(428, 'Send If-Match with the ETag that a GET of the resource gives.');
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
): Precondition | undefined {
  if (method !== 'GET') {
    refusals[precondition ?? 'none'](request);
  }

  return precondition && preconditionOf(request);
}
