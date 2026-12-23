import type { z } from 'zod';

import type { PageRequest } from '../store/index.ts';
import type { Output, PageOutput } from './output.ts';
import type { AnyContext, Authenticator, Contract, Created, Handler, Input, Middleware, Route } from './route.ts';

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

  /** Takes a body of this many bytes at most, where JSON has 128 KiB and a form 10 MB: `maxBody(1 << 20)`. */
  maxBody(maxBody: number): RouteBuilder<Given, Returned> {
    return this.#with({ maxBody });
  }

  /** Answers a page of values, that the handler reads with `page`. */
  returns<T>(returns: PageOutput<T>): RouteBuilder<Given & { page: PageRequest }, T>;
  /** Answers this value in `data`; without it the route answers `204`. */
  returns<T>(returns: Output<T>): RouteBuilder<Given, T>;
  returns<T>(returns: Output<T>): RouteBuilder<Given, T> {
    return this.#with({ returns });
  }

  /** Answers `201` with the resource that the handler gives: `created(user)`. */
  creates<T>(returns: z.ZodType<unknown, T>): RouteBuilder<Given, Created<T>> {
    return this.#with({ returns, status: 201 });
  }

  /** Answers `401` to a request without a session, and gives the session to the handler. */
  requireSession<T>(session: Authenticator<T>): RouteBuilder<Given & { session: T }, Returned> {
    return this.#with({ session });
  }

  /** Lets an AI agent call the route, as a tool of `POST /mcp`: expose only what an agent should be able to do. */
  mcp(): RouteBuilder<Given, Returned> {
    return this.#with({ mcp: true });
  }

  /** Runs middlewares around this route, inside those of its groups, the first one outermost. */
  use(...middlewares: readonly Middleware[]): RouteBuilder<Given, Returned> {
    return this.#with({ use: [...(this.#contract.use ?? []), ...middlewares] });
  }

  /** The route, answered by this handler. */
  handle(handler: Handler<Given, Returned>): Route {
    // The contract checks the input before the handler, whose types the application does not know.
    const handle = handler as unknown as (context: AnyContext) => unknown;

    return { ...this.#address, contract: this.#contract, handle };
  }
}
