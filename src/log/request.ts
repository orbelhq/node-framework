import type { LoggedRequest } from './line.ts';

/** Stands for the route of an address that no route has. */
const unmatched = 'unmatched';

const methods: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

// What the schema of the log format takes for a route, and what it refuses in one.
const routeShape = /^(\/([0-9._~-]*[A-Za-z][A-Za-z0-9._~-]*|\{[A-Za-z_]\w*\}))+$/;
const uuid = /[\dA-Fa-f]{8}(-[\dA-Fa-f]{4}){3}-[\dA-Fa-f]{12}/;
const longestRoute = 500;

/**
 * The route of a line, from its template: `/v1/orders/{id}`. A character that the format refuses is left out, as the
 * `@` of `/users/@me`, and a template that it refuses whole is `unmatched`.
 */
export function loggedRoute(template: string): string {
  const route = template.replace(/[^\w./~{}-]/g, '');

  return route.length <= longestRoute && routeShape.test(route) && !uuid.test(route) ? route : unmatched;
}

/** A request while it is answered: what its lines say of it. Its id and its trace were checked. */
export class TrackedRequest {
  readonly id: string;
  readonly trace: string | null;
  readonly #method: string;
  readonly #started = performance.now();
  #route = unmatched;

  constructor({ id, trace, method }: Readonly<{ id: string; trace?: string | undefined; method: string }>) {
    this.id = id;
    this.trace = trace ?? null;
    this.#method = methods.has(method) ? method : 'OTHER';
  }

  /** Says the route that the router found, as `loggedRoute` writes it. */
  matched(route: string): void {
    this.#route = route;
  }

  /** What a line says of the request, with the time since it came once it has a status. */
  logged(status?: number): LoggedRequest {
    const { id, trace } = this;
    const milliseconds = Math.round((performance.now() - this.#started) * 10) / 10;

    return {
      ...{ id, trace, method: this.#method, route: this.#route },
      ...(status !== undefined && { answer: { status, milliseconds } }),
    };
  }
}
