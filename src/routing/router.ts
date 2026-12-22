import { RouteBuilder } from './builder.ts';
import type { Method, Middleware, Route } from './route.ts';

type Declared<Prefix extends string, Path extends string> = RouteBuilder<`${Prefix}${Path}`>;

/** Where a router sends the routes it declares, and the middlewares they all share. */
export interface RouterOptions {
  readonly add: (route: Route) => void;
  readonly use?: readonly Middleware[];
}

/**
 * Declares routes under a prefix. What a route reads and returns types its handler, which comes last:
 * `router.get('/users/{id}').returns(UserResponse).handle(({ params }) => users.find(params.id))`.
 */
export class Router<Prefix extends string = ''> {
  readonly #prefix: Prefix;
  readonly #options: RouterOptions;

  constructor(prefix: Prefix, options: RouterOptions) {
    this.#prefix = prefix;
    this.#options = options;
  }

  /** Reads one or more resources. */
  get<const Path extends string>(path: Path): Declared<Prefix, Path> {
    return this.#route('GET', path);
  }

  /** Creates a resource. */
  post<const Path extends string>(path: Path): Declared<Prefix, Path> {
    return this.#route('POST', path);
  }

  /** Replaces a resource. */
  put<const Path extends string>(path: Path): Declared<Prefix, Path> {
    return this.#route('PUT', path);
  }

  /** Changes the fields sent. */
  patch<const Path extends string>(path: Path): Declared<Prefix, Path> {
    return this.#route('PATCH', path);
  }

  /** Removes a resource. */
  delete<const Path extends string>(path: Path): Declared<Prefix, Path> {
    return this.#route('DELETE', path);
  }

  #route<Path extends string>(method: Method, path: Path): Declared<Prefix, Path> {
    const { add, use = [] } = this.#options;

    return new RouteBuilder({ use }, (route) => {
      add({ ...route, method, path: `${this.#prefix}${path}` });
    });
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
