import type { z } from 'zod';

import type { PageRequest } from '../data/index.ts';
import type { Output, PageOutput } from './output.ts';
import {
  type Accepted,
  type AnyContext,
  type Authenticator,
  checkContract,
  type Contract,
  type Created,
  type accountNeeded,
  type Handler,
  type Input,
  type Middleware,
  type Precondition,
  type Route,
} from './route.ts';

/** Refuses, with the reason as a type, a session whose account does not say whose key an `Idempotency-Key` is. */
type OwnsKeys<Given extends Input> = Given extends { readonly session: infer Session }
  ? [Session] extends [{ readonly account: string }]
    ? unknown
    : typeof accountNeeded
  : unknown;

/**
 * Says what a route reads and answers, one call for each part. `handle` comes last, since these calls type the handler,
 * and gives the route.
 */
export class RouteBuilder<Given extends Input, Returned = void> {
  readonly #address: Pick<Route, 'method' | 'path'>;
  readonly #contract: Contract;

  constructor(address: Pick<Route, 'method' | 'path'>, contract: Contract) {
    this.#address = address;
    this.#contract = contract;
  }

  #with<MoreGiven extends Input, NowReturned>(part: Contract): RouteBuilder<MoreGiven, NowReturned> {
    return new RouteBuilder(this.#address, { ...this.#contract, ...part });
  }

  /** Names the operation in the OpenAPI document. */
  summary(summary: string): RouteBuilder<Given, Returned> {
    return this.#with({ summary });
  }

  /** Reads the query string, an object: each text is read as the type of its field. */
  query<T>(query: z.ZodType<T, Readonly<Record<string, unknown>>>): RouteBuilder<Given & { query: T }, Returned> {
    return this.#with({ query });
  }

  /** Reads the JSON body. One with a `z.file()` in its fields is a form, `multipart/form-data`, up to 10 MB. */
  body<T>(body: z.ZodType<T>): RouteBuilder<Given & { body: T }, Returned> {
    return this.#with({ body });
  }

  /**
   * Takes a body of this many bytes at most, where a form has 10 MB and any other body 128 KiB: `maxBody(1 << 20)`. It
   * also bounds the body that the handler reads itself, as that of a signed webhook.
   */
  maxBody(maxBody: number): RouteBuilder<Given, Returned> {
    return this.#with({ maxBody });
  }

  /** Answers a page of values, that the handler reads with `page`. */
  returns<T>(returns: PageOutput<T>): RouteBuilder<Given & { page: PageRequest }, T>;
  /** Answers this value in `data`; without it the route answers `204`. */
  returns<T>(returns: Output<T>): RouteBuilder<Given, T>;
  returns<T>(returns: Output<T>): RouteBuilder<Given, T> {
    return this.#with({ returns: returns as Output<unknown> });
  }

  /** Answers `201` with the resource that the handler gives: `created(user)`. */
  creates<T>(returns: Exclude<Output<T>, PageOutput<T>>): RouteBuilder<Given, Created<T>> {
    return this.#with({ returns: returns as Output<unknown>, status: 201 });
  }

  /** Answers `202` with how the work goes, that the handler started: `accepted(job, { location, retryAfter: 5 })`. */
  accepts<T>(returns: Exclude<Output<T>, PageOutput<T>>): RouteBuilder<Given, Accepted<T>> {
    return this.#with({ returns: returns as Output<unknown>, status: 202 });
  }

  /**
   * Lets a client, and the caches between, use the answer of a `GET` for these seconds without asking again:
   * `cache(3600)`. The answer to a request with `Authorization` or the session cookie stays private. Without it, a
   * client keeps the answer but asks each time whether its `ETag` is still the same.
   */
  cache(seconds: number): RouteBuilder<Given, Returned> {
    return this.#with({ cache: seconds });
  }

  /** Answers `401` to a request without a session, and gives the session to the handler. */
  requireSession<T>(session: Authenticator<T>): RouteBuilder<Given & { session: T }, Returned> {
    if (this.#contract.idempotent) {
      throw new TypeError(
        `${this.#address.path}: requireSession comes before idempotent, whose keys are its account's.`,
      );
    }

    return this.#with({ session });
  }

  /** Gives `precondition` to the handler. A write that does not say so refuses a request with `If-Match`, unchecked. */
  precondition(): RouteBuilder<Given & { precondition: Precondition }, Returned> {
    return this.#with({ precondition: 'optional' });
  }

  /** Answers `428` to a request without `If-Match` (RFC 6585 §3), and gives `precondition` to the handler. */
  requirePrecondition(): RouteBuilder<Given & { precondition: Precondition }, Returned> {
    return this.#with({ precondition: 'required' });
  }

  /**
   * Runs a `POST` or a `PATCH` once, however many times its client sends it with the same `Idempotency-Key`: the others
   * get the answer of the first (draft-ietf-httpapi-idempotency-key-header). `400` without a key, `409` while the first
   * one runs, `422` when the key came with another request. An error and a `5xx` are not kept: nothing was written, and
   * the key serves again.
   *
   * The handler runs in a transaction of the database, which also keeps its answer, for `IDEMPOTENCY_LIFETIME`
   * seconds: do not answer a secret, and call no slow service. An answer sent again says `Idempotent-Replayed: true`.
   * The table is one of your migrations, that `orbel make migration idempotency` writes: without it, the API does not
   * start.
   *
   * A key belongs to the `account` of the session, or else to the `Authorization` that the client sends.
   *
   * @experimental It follows a draft of the IETF, and may change in a minor release.
   */
  idempotent(this: OwnsKeys<Given> & RouteBuilder<Given, Returned>): RouteBuilder<Given, Returned> {
    return this.#with({ idempotent: true });
  }

  /** Describes a header of the success in the OpenAPI document, where those of Orbel, such as `ETag`, are already. */
  header(name: string, description: string): RouteBuilder<Given, Returned> {
    return this.#with({ headers: { ...this.#contract.headers, [name]: description } });
  }

  /** Lets an AI agent call the route, as a tool of `POST /mcp`: expose only what an agent should be able to do. */
  mcp(): RouteBuilder<Given, Returned> {
    return this.#with({ mcp: true });
  }

  /** Runs middlewares around this route, inside those of its groups, the first one outermost. */
  use(...middlewares: readonly Middleware[]): RouteBuilder<Given, Returned> {
    return this.#with({ use: [...(this.#contract.use ?? []), ...middlewares] });
  }

  /** The route, answered by this handler. Throws when two parts of its contract contradict each other. */
  handle(handler: Handler<Given, Returned>): Route {
    // The contract checks the input before the handler, whose types the application does not know.
    const handle = handler as unknown as (context: AnyContext) => unknown;

    checkContract({ ...this.#address, contract: this.#contract });

    return { ...this.#address, contract: this.#contract, handle };
  }
}
