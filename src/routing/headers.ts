import type { HeaderValues } from '../headers/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import { VersionedOutput } from './output.ts';
import { type Route, successStatus } from './route.ts';

/** A header that a request sends. */
export interface HeaderParameter extends JsonSchema {
  readonly name: string;
  readonly in: 'header';
  readonly required: boolean;
  readonly description: string;
  readonly schema: JsonSchema;
}

const text = { type: 'string' };

/** The headers that a route reads. */
export function sentHeaders({ contract: { precondition, idempotent = false } }: Route): readonly HeaderParameter[] {
  const headers = [
    {
      isRead: precondition !== undefined,
      name: 'If-Match',
      required: precondition === 'required',
      description: 'The ETag of the version that the client read: 412 when it is no longer the current one.',
    },
    {
      isRead: idempotent,
      name: 'Idempotency-Key',
      required: true,
      description: 'A new UUID, and the same one to send this request again: it runs once.',
    },
  ];

  return headers
    .filter(({ isRead }) => isRead)
    .map(({ name, required, description }) => ({ name, in: 'header', required, description, schema: text }));
}

/**
 * Whether the success of an action, such as `POST /orders/{id}/pay`, names the new version of a model. The tag of any
 * other body would be that of no resource, and the next `If-Match` would be refused.
 */
export function namesVersion({ method, contract: { returns } }: Route, status: number): boolean {
  return method === 'POST' && status === 200 && returns instanceof VersionedOutput;
}

// The methods whose 200 shows the resource of their path. That of a DELETE is no version of it.
const showing: ReadonlySet<string> = new Set(['GET', 'PUT', 'PATCH']);

function hasTag(route: Route, status: number): boolean {
  const showsResource = status === 201 || (status === 200 && showing.has(route.method));

  return namesVersion(route, status) || (showsResource && route.contract.returns !== undefined);
}

// What Orbel adds to a success of some statuses.
const statusHeaders: Readonly<Record<number, HeaderValues>> = {
  201: { Location: 'The path of what was created.' },
  202: { Location: 'The path that tells how the work goes.', 'Retry-After': 'The seconds to wait before asking.' },
};

/** The headers of the success of a route: those of Orbel, and those that its contract describes. */
export function answeredHeaders(route: Route): JsonSchema {
  const status = successStatus(route);
  const { idempotent, headers: described } = route.contract;
  const descriptions = {
    ...(hasTag(route, status) && { ETag: 'The version, for If-Match and If-None-Match.' }),
    ...statusHeaders[status],
    ...(idempotent && { 'Idempotent-Replayed': 'true when the answer is the one that the key already got.' }),
    ...described,
  };
  const headers = Object.entries(descriptions).map(([name, description]) => [name, { description, schema: text }]);

  return headers.length > 0 ? { headers: Object.fromEntries(headers) as JsonSchema } : {};
}
