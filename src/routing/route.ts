import type { z } from 'zod';

import type { Check, PageRequest } from '../data/index.ts';
import type { Output } from './output.ts';
import { publicPath } from './path.ts';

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
  /** The trace that the request belongs to, when its `traceparent` names one (W3C Trace Context). */
  readonly trace?: string | undefined;
}

/** Answers what follows it in the chain: the next middleware, or the route. It never throws. */
export type Next = () => Promise<Response>;

/** Runs around the routes: answers by itself, or changes the response of `next()`. An error it throws is answered. */
export type Middleware = (exchange: Exchange, next: Next) => Response | Promise<Response>;

/** Finds who sends a request, before its input is read. Throws a `401` for a request without valid credentials. */
export interface Authenticator<Session> {
  authenticate(request: Request): Session | Promise<Session>;
}

/**
 * The `If-Match` and the `If-None-Match` of a write (RFC 9110 §13.1), so that no client writes over a change that it
 * has not seen. Refuses with `412` a version that `If-Match` does not name, or that `If-None-Match` does.
 */
export interface Precondition {
  /**
   * Checks the stored row as a `GET` shows it. The table calls it on the row that it holds:
   * `users.update(params.id, body, precondition.on(UserResponse))`.
   */
  readonly on: <T>(output: Output<T>) => Check<NoInfer<T>>;
  /**
   * Checks the version of a model that has one of its own, which a `versioned` output names. The write that follows
   * still has to refuse a version that changed in the meantime, as `UPDATE ... WHERE version = ?`.
   */
  readonly version: (version: number | string) => void;
  /**
   * The version that `If-Match` names, for a use case that compares it itself and refuses with an error of its own
   * domain: `precondition.expected(Number)`, or `String`. It is `undefined` without `If-Match`, and for `*`, which any
   * version matches.
   */
  readonly expected: <V extends number | string>(read: (text: string) => V) => V | undefined;
}

/** What a route reads, already validated: only what its chain declares is there. */
export interface Input {
  readonly params?: unknown;
  readonly query?: unknown;
  readonly body?: unknown;
  readonly session?: unknown;
  /** The page asked by `?page=2&per_page=20`, on a route that returns a page. */
  readonly page?: PageRequest;
  /** The version that the client read, on a route that checks it. */
  readonly precondition?: Precondition;
}

/** The parameter of a path `/users/{id:int}`. */
export interface ById {
  readonly id: number;
}

/**
 * What a handler receives: the request, and its input. A handler written apart from its route names what it reads:
 * `Context<{ params: ById; body: UpdateParams }>`.
 */
export type Context<Given extends Input = Input> = Exchange & Given;

/** The context of a route whose types are not known, as the application sees every route. */
export type AnyContext = Context<{ readonly params: Readonly<Record<string, string | number>> } & Input>;

/** The contract of a route: what it reads and what it answers, validated, typed and documented from one place. */
export interface Contract {
  /** Names the operation in the OpenAPI document. */
  readonly summary?: string;
  /** The query string, an object: each text is read as the type of its field. */
  readonly query?: z.ZodType;
  /** The JSON body. One with a `z.file()` in its fields is a form, `multipart/form-data`, up to 10 MB. */
  readonly body?: z.ZodType;
  /** The most bytes of the body, read by its schema or by the handler: 10 MB of a form, 128 KiB otherwise. */
  readonly maxBody?: number;
  /** The value in `data`; without it the route answers `204`. */
  readonly returns?: Output<unknown>;
  /** The status of a success, `200` or `204` by default. */
  readonly status?: number;
  /** Who may call the route: any other request answers `401`. */
  readonly session?: Authenticator<unknown>;
  /** Whether the handler checks `If-Match`, and whether a request must send it. */
  readonly precondition?: 'optional' | 'required';
  /** Whether a request sends an `Idempotency-Key`, so that the handler runs once for all that have the same. */
  readonly idempotent?: boolean;
  /** The seconds that a client may use the answer of a `GET` without asking again. */
  readonly cache?: number;
  /** What each header of a success says, by name, in the OpenAPI document. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Lets an AI agent call the route, as a tool of `POST /mcp`: expose only what an agent should be able to do. */
  readonly mcp?: boolean;
  /** The middlewares of the route, those of its groups first, the first one outermost. */
  readonly use?: readonly Middleware[];
}

interface ReplyInit<Status extends number = number> {
  readonly status: Status;
  readonly headers?: Readonly<Record<string, string>>;
}

class StatedReply<T> {
  readonly value: T;
  readonly init: ReplyInit;

  constructor(value: T, init: ReplyInit) {
    this.value = value;
    this.init = init;
  }
}

/** The status and headers that a handler gives with its value: `new Reply(user, { status: 200, headers })`. */
export type Reply<T> = StatedReply<T>;

/** The value of a reply, `undefined` for a status that HTTP sends without a body. */
type ValueOf<T, Status extends number> = [Extract<Status, 204 | 205 | 304>] extends [never] ? T : undefined;

/** Makes a `Reply`. The type of its class would hide the status that a handler writes from the check of its value. */
export const Reply = StatedReply as new <T, Status extends number = number>(
  value: ValueOf<T, Status>,
  init: ReplyInit<Status>,
) => Reply<T>;

/** Why an idempotent route refuses a session, for the compiler and for a project without types. */
export const accountNeeded =
  'The session of an idempotent route has an account, a text: its keys are not those of another.';

/** Where a new resource is: its id under the path of the request, or a path of its own. */
type Place = number | string | { readonly location: string };

/** The answer of a route that creates a resource: `201`, with its `Location`. */
export class Created<T> {
  readonly value: T;
  readonly place: Place;

  constructor(value: T, place: Place) {
    this.value = value;
    this.place = place;
  }
}

/** Answers `201` with a new resource, on a route that `creates` it: `created(await users.create(body))`. */
export function created<T extends { readonly id: number | string }>(value: T): Created<T>;
/**
 * Answers `201` with a new resource that its path names in another way, `created(post, post.slug)`, or that is
 * not under the path of the request, `created(payment, { location: '/v1/payments/9' })`.
 */
export function created<T>(value: T, place: Place): Created<T>;
export function created<T extends { readonly id: number | string }>(value: T, place: Place = value.id): Created<T> {
  return new Created(value, place);
}

/** The answer of a route that started work which ends later: `202`. */
export class Accepted<T> {
  readonly value: T;
  readonly progress: Progress;

  constructor(value: T, progress: Progress) {
    this.value = value;
    this.progress = progress;
  }
}

/** Where a client follows the work that it asked for. */
export interface Progress {
  /** The path that tells how the work goes: `/v1/exports/9`. */
  readonly location?: string;
  /** The seconds to wait before asking. */
  readonly retryAfter?: number;
}

/**
 * Answers `202` for work which ends later, on a route that `accepts` it:
 * `accepted(job, { location: '/v1/exports/9', retryAfter: 5 })`.
 */
export function accepted<T>(value: T, progress: Progress = {}): Accepted<T> {
  return new Accepted(value, progress);
}

/**
 * What a handler returns: the value of the route, a `Reply` with it, or a `Response` sent as it is. A route that
 * `creates` or `accepts` has its status already: its handler returns `created(...)` or `accepted(...)`, and no `Reply`.
 */
export type Answer<T> = [T] extends [Created<unknown> | Accepted<unknown>] ? T | Response : T | Reply<T> | Response;

/** Answers the requests of a route. */
export type Handler<Given extends Input, Returned> = (
  context: Context<Given>,
) => Answer<Returned> | Promise<Answer<Returned>>;

/** A route: a method, a path, its contract and its handler, whose types are checked and forgotten. */
export interface Route {
  readonly method: Method;
  readonly path: string;
  readonly contract: Contract;
  handle(context: AnyContext): unknown;
}

// What a contract cannot say, with the reason.
const contradictions: readonly (readonly [is: (method: Method, contract: Contract) => boolean, reason: string])[] = [
  [(method, { precondition }) => method === 'GET' && precondition !== undefined, 'only a write checks If-Match'],
  [(_method, { precondition, mcp }) => precondition === 'required' && mcp === true, 'an AI agent sends no If-Match'],
  [
    (method, { idempotent }) => idempotent === true && method !== 'POST' && method !== 'PATCH',
    'only a POST or a PATCH is idempotent by a key: HTTP says so of the others',
  ],
  [(method, { cache }) => method !== 'GET' && cache !== undefined, 'only the answer of a GET is kept by its client'],
  [
    (_method, { cache = 1 }) => !Number.isSafeInteger(cache) || cache < 1,
    'an answer is kept for a whole number of seconds, from 1',
  ],
  [(_method, { idempotent, mcp }) => idempotent === true && mcp === true, 'an AI agent sends no Idempotency-Key'],
];

/** Throws when two parts of the contract of a route contradict each other. */
export function checkContract({ method, path, contract }: Omit<Route, 'handle'>): void {
  const contradiction = contradictions.find(([isWrong]) => isWrong(method, contract));

  if (contradiction !== undefined) {
    throw new TypeError(`${method} ${path}: ${contradiction[1]}.`);
  }
}

/** The status that a route answers a success with, unless its handler says another one. */
export function successStatus({ contract: { returns, status } }: Route): number {
  return status ?? (returns === undefined ? 204 : 200);
}

/** The name of a route in the OpenAPI document and for an AI agent: `get_v1_users_id`. */
export function operationName({ method, path }: Pick<Route, 'method' | 'path'>): string {
  return `${method}${publicPath(path)}`
    .toLowerCase()
    .replace(/[^a-z\d]+/g, '_')
    .replace(/_$/, '');
}
