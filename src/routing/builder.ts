import type { z } from 'zod';

import type { Output } from './output.ts';
import type { Authenticator, Contract, Handler, Middleware, Route } from './route.ts';

/** Takes a route once its handler is known. */
export type Declare = (route: Pick<Route, 'contract' | 'handle'>) => void;

/**
 * Says what a route reads and answers, one call for each part. `handle` comes last, since these calls type the
 * handler, and declares the route: nothing is served before it.
 */
export class RouteBuilder<
  Path extends string,
  Query = undefined,
  Body = undefined,
  Returned = void,
  Session = undefined,
> {
  readonly #contract: Contract<Query, Body, Returned, Session>;
  readonly #declare: Declare;

  constructor(contract: Contract<Query, Body, Returned, Session>, declare: Declare) {
    this.#contract = contract;
    this.#declare = declare;
  }

  /** Names the operation in the OpenAPI document. */
  summary(summary: string): RouteBuilder<Path, Query, Body, Returned, Session> {
    return new RouteBuilder({ ...this.#contract, summary }, this.#declare);
  }

  /** Reads the query string, an object: each text is read as the type of its field. */
  query<T>(query: z.ZodType<T, Readonly<Record<string, unknown>>>): RouteBuilder<Path, T, Body, Returned, Session> {
    return new RouteBuilder({ ...this.#contract, query }, this.#declare);
  }

  /** Reads the JSON body. One with a `z.file()` in its fields is a form, `multipart/form-data`, up to 10 MB. */
  body<T>(body: z.ZodType<T>): RouteBuilder<Path, Query, T, Returned, Session> {
    return new RouteBuilder({ ...this.#contract, body }, this.#declare);
  }

  /** Answers this value in `data`; without it the route answers `204`. */
  returns<T>(returns: Output<T>): RouteBuilder<Path, Query, Body, T, Session> {
    return new RouteBuilder({ ...this.#contract, returns }, this.#declare);
  }

  /** Answers `401` to a request without a session. */
  requireSession<T>(session: Authenticator<T>): RouteBuilder<Path, Query, Body, Returned, T> {
    return new RouteBuilder({ ...this.#contract, session }, this.#declare);
  }

  /** Lets an AI agent call the route, as a tool of `POST /mcp`: expose only what an agent should be able to do. */
  mcp(): RouteBuilder<Path, Query, Body, Returned, Session> {
    return new RouteBuilder({ ...this.#contract, mcp: true }, this.#declare);
  }

  /** Runs middlewares around this route only, the first one outermost. */
  use(...middlewares: readonly Middleware[]): RouteBuilder<Path, Query, Body, Returned, Session> {
    const { use = [] } = this.#contract;

    return new RouteBuilder({ ...this.#contract, use: [...use, ...middlewares] }, this.#declare);
  }

  /** Declares the route, answered by this handler. */
  handle(handler: Handler<Path, Query, Body, Returned, Session>): void {
    this.#declare({ contract: this.#contract, handle: handler });
  }
}
