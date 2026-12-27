import type { Exchange, Middleware } from '../routing/index.ts';
import type { Failures } from './failure.ts';

type Run<E extends Exchange> = (exchange: E) => Response | Promise<Response>;

/** One link of a chain. It answers an error of its own, so that what is around it always gets a response. */
export class Link<E extends Exchange> {
  readonly #run: Run<E>;
  readonly #failures: Failures;

  constructor(run: Run<E>, failures: Failures) {
    this.#run = run;
    this.#failures = failures;
  }

  async answer(exchange: E): Promise<Response> {
    try {
      return await this.#run(exchange);
    } catch (error) {
      return this.#failures.answer(exchange, error);
    }
  }

  /** This link inside the middleware. */
  within(middleware: Middleware): Link<E> {
    const run: Run<E> = (exchange) => this.#failures.run(() => middleware(exchange, this.answer.bind(this, exchange)));

    return new Link(run, this.#failures);
  }
}

/** The link inside every middleware, the first one outermost. Built once, not at each request. */
export function chain<E extends Exchange>(middlewares: readonly Middleware[], last: Link<E>): Link<E> {
  return middlewares.reduceRight((next, middleware) => next.within(middleware), last);
}
