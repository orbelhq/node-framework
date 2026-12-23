import { RouteBuilder } from './builder.ts';
import type { PathParams } from './path.ts';
import type { Authenticator, Contract, Input, Method, Middleware, Route } from './route.ts';

/** The routes of a module, in the order of the documentation. A group stands in the list as its own list. */
export type RouteList = readonly (Route | RouteList)[];

/** What the chain of a route starts from: the parameters of its whole path, and the session of its group. */
type Declared<Path extends string, Guard extends Input> = RouteBuilder<Guard & { params: PathParams<Path> }>;

/** The routes under a prefix, that share its guards. */
export class Group<Prefix extends string, Guard extends Input> {
  readonly #prefix: Prefix;
  readonly #contract: Contract;

  constructor(prefix: Prefix, contract: Contract) {
    this.#prefix = prefix;
    this.#contract = contract;
  }

  /** Reads one or more resources. */
  get<const Path extends string>(path: Path): Declared<`${Prefix}${Path}`, Guard> {
    return this.#route('GET', path);
  }

  /** Creates a resource, or runs an action on one. */
  post<const Path extends string>(path: Path): Declared<`${Prefix}${Path}`, Guard> {
    return this.#route('POST', path);
  }

  /** Replaces a resource. */
  put<const Path extends string>(path: Path): Declared<`${Prefix}${Path}`, Guard> {
    return this.#route('PUT', path);
  }

  /** Changes the fields sent. */
  patch<const Path extends string>(path: Path): Declared<`${Prefix}${Path}`, Guard> {
    return this.#route('PATCH', path);
  }

  /** Removes a resource. */
  delete<const Path extends string>(path: Path): Declared<`${Prefix}${Path}`, Guard> {
    return this.#route('DELETE', path);
  }

  #route<Path extends string>(method: Method, path: string): Declared<Path, Guard> {
    return new RouteBuilder({ method, path: `${this.#prefix}${path}` }, this.#contract);
  }

  /** A group under a longer prefix, with the guards of this one. */
  group<const Path extends string>(path: Path): Group<`${Prefix}${Path}`, Guard> {
    return new Group(`${this.#prefix}${path}`, this.#contract);
  }

  /** Answers `401` on every route of the group to a request without a session. */
  requireSession<T>(session: Authenticator<T>): Group<Prefix, Guard & { session: T }> {
    return new Group(this.#prefix, { ...this.#contract, session });
  }

  /** Runs middlewares around every route of the group, the first one outermost. */
  use(...middlewares: readonly Middleware[]): Group<Prefix, Guard> {
    return new Group(this.#prefix, { ...this.#contract, use: [...(this.#contract.use ?? []), ...middlewares] });
  }

  /** The routes of the group: `.routes((user) => [user.delete('').handle(users.delete)])`. */
  routes(list: (group: this) => RouteList): RouteList {
    return list(this);
  }
}

/**
 * Where every route starts. What it reads and returns types its handler, which comes last:
 * `route.get('/users/{id:int}').returns(UserResponse).handle(({ params }) => users.find(params.id))`.
 */
export const route = new Group('', {});

/** The routes of a list, those of its groups included, under a prefix and inside its middlewares. */
export function flatten(list: RouteList, prefix: string, use: readonly Middleware[]): readonly Route[] {
  const routes = (list as readonly unknown[]).flat(Infinity) as readonly Route[];

  return routes.map(({ path, contract, ...declared }) => ({
    ...declared,
    path: `${prefix}${path}`,
    contract: { ...contract, use: [...use, ...(contract.use ?? [])] },
  }));
}
