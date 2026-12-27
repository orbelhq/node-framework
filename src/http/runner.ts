import { attemptOf, type IdempotencyKeys } from '../idempotency/index.ts';
import type { AnyContext, Exchange, Route } from '../routing/index.ts';
import { ContextReader } from './context.ts';
import type { Failures } from './failure.ts';
import { SentPrecondition } from './precondition.ts';
import { type FindRead, ReplyWriter } from './reply.ts';

/** A request whose route is found. */
export interface RoutedExchange extends Exchange {
  readonly params: AnyContext['params'];
}

/** What a runner needs of its API. */
export interface RunnerContext {
  readonly findRead: FindRead;
  readonly keys: IdempotencyKeys;
  readonly failures: Failures;
}

/** Runs the handler of a route on each request: its input read before, and its answer written after. */
export class RouteRunner {
  readonly #route: Route;
  readonly #reader: ContextReader;
  readonly #writer: ReplyWriter;
  readonly #keys: IdempotencyKeys;
  readonly #failures: Failures;

  constructor(route: Route, { findRead, keys, failures }: RunnerContext) {
    this.#route = route;
    this.#reader = new ContextReader(route);
    this.#writer = new ReplyWriter(route, findRead);
    this.#keys = keys;
    this.#failures = failures;
  }

  async run({ params, ...exchange }: RoutedExchange): Promise<Response> {
    const { idempotent = false, body } = this.#route.contract;

    if (!idempotent) {
      return this.#handle(await this.#reader.read(exchange, params));
    }

    const copy = body && exchange.request.clone();
    const context = await this.#reader.read(exchange, params);

    return this.#keys.answer(await attemptOf(context, copy), () => this.#handle(context));
  }

  async #handle(context: AnyContext): Promise<Response> {
    const answer = await this.#failures.run(() => this.#route.handle(context));

    if (context.precondition instanceof SentPrecondition) {
      context.precondition.checkCompared();
    }

    return this.#writer.write(context, answer);
  }
}
