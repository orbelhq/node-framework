import type { Fields } from '../schema/index.ts';
import type { Contract, Handler, Method, Middleware, Route } from './route.ts';

type Declare<Prefix extends string> = <
  const Path extends string,
  Query extends Fields = Fields,
  Body = undefined,
  Returned = void,
  Session = undefined,
>(
  path: Path,
  contract: Contract<Query, Body, Returned, Session>,
  handler: Handler<`${Prefix}${Path}`, Query, NoInfer<Body>, NoInfer<Returned>, NoInfer<Session>>,
) => void;

/** Where a router sends the routes it declares, and the middlewares they all share. */
export interface RouterOptions {
  readonly add: (route: Route) => void;
  readonly use?: readonly Middleware[];
}

/**
 * Declares routes under a prefix. The contract of a route types its handler:
 * `router.get('/users/{id}', { returns: UserResponse }, ({ params }) => users.find(params.id))`.
 */
export class Router<Prefix extends string = ''> {
  readonly #prefix: Prefix;
  readonly #options: RouterOptions;

  /** Reads one or more resources. */
  readonly get: Declare<Prefix>;
  /** Creates a resource. */
  readonly post: Declare<Prefix>;
  /** Replaces a resource. */
  readonly put: Declare<Prefix>;
  /** Changes the fields sent. */
  readonly patch: Declare<Prefix>;
  /** Removes a resource. */
  readonly delete: Declare<Prefix>;

  constructor(prefix: Prefix, options: RouterOptions) {
    this.#prefix = prefix;
    this.#options = options;
    this.get = this.#declare('GET');
    this.post = this.#declare('POST');
    this.put = this.#declare('PUT');
    this.patch = this.#declare('PATCH');
    this.delete = this.#declare('DELETE');
  }

  #declare(method: Method): Declare<Prefix> {
    return (path, contract, handler) => {
      const { add, use = [] } = this.#options;
      const chain = { ...contract, use: [...use, ...(contract.use ?? [])] };

      add({ method, path: `${this.#prefix}${path}`, contract: chain, handle: handler });
    };
  }

  /** Declares routes under a longer prefix, with middlewares they share: `router.group('/admin', [adminOnly], ...)`. */
  group<const Path extends string>(
    path: Path,
    use: readonly Middleware[],
    declare: (router: Router<`${Prefix}${Path}`>) => void,
  ): void {
    const { add, use: shared = [] } = this.#options;

    declare(new Router(`${this.#prefix}${path}` as const, { add, use: [...shared, ...use] }));
  }
}
