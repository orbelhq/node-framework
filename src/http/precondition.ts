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

function checkSent(isSent: boolean, precondition: Route['contract']['precondition']): void {
  if (isSent && precondition === undefined) {
    throw new Problem(412, 'This route does not check If-Match: send the request without it.');
  }

  if (!isSent && precondition === 'required') {
    throw new Problem(428, 'Send If-Match with the ETag that a GET of the resource gives.');
  }
}

/**
 * The precondition that the handler of a route checks. A write that checks none refuses `If-Match` with a `412`: the
 * client would believe that it was checked.
 */
export function readPrecondition(
  { method, contract: { precondition } }: Omit<Route, 'handle'>,
  request: Request,
): Precondition | undefined {
  if (method !== 'GET') {
    checkSent(request.headers.has('If-Match'), precondition);
  }

  return precondition && preconditionOf(request);
}
