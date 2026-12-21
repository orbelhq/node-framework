import type { Exchange, Middleware } from '../routing/index.ts';

type Run<E extends Exchange> = (exchange: E) => Response | Promise<Response>;

type Recover = (exchange: Exchange, error: unknown) => Response;

/** One link of a chain. It answers an error of its own, so that what is around it always gets a response. */
export class Link<E extends Exchange> {
  readonly #run: Run<E>;
  readonly #recover: Recover;

  constructor(run: Run<E>, recover: Recover) {
    this.#run = run;
    this.#recover = recover;
  }

  async answer(exchange: E): Promise<Response> {
    try {
      return await this.#run(exchange);
    } catch (error) {
      return this.#recover(exchange, error);
    }
  }

  /** This link inside the middleware. */
  within(middleware: Middleware): Link<E> {
    return new Link((exchange) => middleware(exchange, this.answer.bind(this, exchange)), this.#recover);
  }
}

/** The link inside every middleware, the first one outermost. Built once, not at each request. */
export function chain<E extends Exchange>(middlewares: readonly Middleware[], last: Link<E>): Link<E> {
  return middlewares.reduceRight((next, middleware) => next.within(middleware), last);
}
