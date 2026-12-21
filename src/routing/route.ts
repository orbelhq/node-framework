import type { Page, PageRequest } from '../database/index.ts';
import {
  type Fields,
  integer,
  type JsonSchema,
  object,
  type ObjectOf,
  type ObjectSchema,
  type Schema,
} from '../schema/index.ts';
import type { PathParams } from './path.ts';

/** The methods a route answers. `HEAD` runs the `GET` route, and `OPTIONS` answers by itself. */
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A request on its way through the API, with what the API knows about it. */
export interface Exchange {
  readonly request: Request;
  readonly url: URL;
  /** The `X-Request-Id` of the response, and of its lines in the log. */
  readonly id: string;
  /** The IP address of the client, behind the trusted proxies. */
  readonly address: string;
}

/** Answers what follows it in the chain: the next middleware, or the route. It never throws. */
export type Next = () => Promise<Response>;

/** Runs around the routes: answers by itself, or changes the response of `next()`. An error it throws is answered. */
export type Middleware = (exchange: Exchange, next: Next) => Response | Promise<Response>;

/** What a route answers: a schema, or a page of one. Only the fields it declares are sent. */
export interface Output<T> {
  jsonSchema(): JsonSchema;
  shape(value: T): unknown;
}

/** Finds who sends a request, before its input is read. Throws a `401` for a request without valid credentials. */
export interface Authenticator<Session> {
  authenticate(request: Request): Session;
}

/**
 * What a handler receives: its input, already validated, and what it answers with. A handler written apart from its
 * route names what it reads: `Context<{ id: number }, unknown, UpdateParams>`.
 */
export interface Context<Params = unknown, Query = unknown, Body = unknown, Session = unknown> extends Exchange {
  readonly params: Params;
  readonly query: Query;
  readonly body: Body;
  /** The session of the request, on a route whose contract asks for one. */
  readonly session: Session;
  /** The page asked by `?page=2&per_page=20`, on a route that returns a page. */
  readonly page: PageRequest;
  /** The path of the resource of that id under this one, for a `201`. */
  readonly location: (id: number | string) => string;
  /**
   * Answers `412` when `If-Match` does not name the current resource as a `GET` shows it, or when `If-None-Match`
   * does (RFC 9110 §13.1). Call it with the resource just read, before changing it: no client then overwrites a
   * change it has not seen.
   */
  readonly checkPrecondition: <T>(output: Output<T>, current: NoInfer<T>) => void;
}

/** The context of a route whose types are not known, as the application sees every route. */
export type AnyContext = Context<Readonly<Record<string, string | number>>>;

/** The contract of a route: what it reads and what it answers, validated, typed and documented from one place. */
export interface Contract<Query extends Fields, Body, Returned, Session = undefined> {
  /** Names the operation in the OpenAPI document. */
  readonly summary?: string;
  /** The query string. */
  readonly query?: ObjectSchema<Query>;
  /** The JSON body, or a `form` that carries files. */
  readonly body?: Schema<Body>;
  /** The value in `data`; without it the route answers `204`. */
  readonly returns?: Output<Returned>;
  /** Who may call the route: any other request answers `401`. */
  readonly session?: Authenticator<Session>;
  /** Lets an AI agent call the route, as a tool of `POST /mcp`: expose only what an agent should be able to do. */
  readonly mcp?: boolean;
  /** Middlewares of this route only, the first one outermost. */
  readonly use?: readonly Middleware[];
}

/** The status and headers that a handler gives with its value. */
export class Reply<T> {
  readonly value: T;
  readonly init: { readonly status: number; readonly headers?: Readonly<Record<string, string>> };

  constructor(value: T, init: Reply<T>['init']) {
    this.value = value;
    this.init = init;
  }
}

/** Answers `201` with the `Location` of the new resource: `created(location(user.id), user)`. */
export function created<T>(location: string, value: T): Reply<T> {
  return new Reply(value, { status: 201, headers: { Location: location } });
}

/** What a handler returns: the value of `returns`, a `Reply` with it, or a `Response` sent as it is. */
export type Answer<T> = T | Reply<T> | Response;

/** Answers the requests of a route. */
export type Handler<Path extends string, Query extends Fields, Body, Returned, Session = undefined> = (
  context: Context<PathParams<Path>, ObjectOf<Query>, Body, Session>,
) => Answer<Returned> | Promise<Answer<Returned>>;

/** A route once declared, its types checked and forgotten. */
export interface Route {
  readonly method: Method;
  readonly path: string;
  readonly contract: Contract<Fields, unknown, unknown, unknown>;
  handle(context: AnyContext): unknown;
}

/** Shows a page, each of its rows with its declared fields only. */
export class PageOutput<T> implements Output<Page<T>> {
  readonly #row: Output<T>;

  constructor(row: Output<T>) {
    this.#row = row;
  }

  jsonSchema(): JsonSchema {
    return { type: 'array', items: this.#row.jsonSchema() };
  }

  shape(page: Page<T>): unknown {
    return page.rows.map((row) => this.#row.shape(row));
  }
}

/** A page of values, answered in `data` with its position in `meta`: `returns: pageOf(UserResponse)`. */
export function pageOf<T>(row: Output<T>): PageOutput<T> {
  return new PageOutput(row);
}

/** The query of a page. The bounds keep the offset an integer that the database holds. */
export const PageQuery = object({
  page: integer().min(1).max(1_000_000_000).default(1),
  per_page: integer().min(1).max(100).default(20),
});

const successes: Readonly<Record<string, number>> = { POST: 201 };

/** The status that a route answers a success with, unless its handler says another one. */
export function successStatus({ method, contract }: Route): number {
  return contract.returns === undefined ? 204 : (successes[method] ?? 200);
}
