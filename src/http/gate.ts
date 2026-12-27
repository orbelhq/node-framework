import type { Config } from '../config/index.ts';
import type { IdempotencyKeys } from '../idempotency/index.ts';
import { type Log, TrackedRequest } from '../log/index.ts';
import { type McpServer, RouteTools } from '../mcp/index.ts';
import type { Exchange, Middleware, Route } from '../routing/index.ts';
import { chain, Link } from './chain.ts';
import { compress } from './compress.ts';
import { Dispatcher } from './dispatcher.ts';
import type { EntryPoint } from './entry.ts';
import type { Failures } from './failure.ts';
import { addDefaultHeaders } from './headers.ts';
import { answerMcp, mcpServer } from './mcp.ts';
import { isRead } from './probes.ts';
import { type RoutedExchange, RouteRunner } from './runner.ts';
import { barePath } from './version.ts';

const mcpPath = '/mcp';

/** What a gate needs of its API. */
export interface GateContext {
  readonly config: Config;
  readonly logger: Log;
  readonly failures: Failures;
  readonly keys: IdempotencyKeys;
  readonly entryPoints: ReadonlyMap<string, EntryPoint>;
}

/** What a request goes through: the entry points of the framework, or the middlewares, then its route. */
export class Gate {
  readonly #context: GateContext;
  readonly #dispatcher: Dispatcher;
  readonly #middlewares: Middleware[] = [];
  readonly #tools = new RouteTools((exchange) => this.#callTool(exchange));
  readonly #mcpServer: McpServer<Exchange>;
  // What answers inside every middleware.
  readonly #core: Link<Exchange>;
  readonly #receiver: Link<Exchange>;
  #entry: Link<Exchange>;

  constructor(context: GateContext) {
    this.#context = context;
    this.#dispatcher = new Dispatcher(context.entryPoints);
    this.#mcpServer = mcpServer(context.config, this.#tools);
    this.#core = new Link((exchange) => this.#dispatch(exchange), context.failures);
    this.#receiver = new Link((exchange) => this.#receive(exchange), context.failures);
    this.#entry = this.#core;
  }

  /** Runs the middlewares around every route, the first one outermost. */
  use(middlewares: readonly Middleware[]): void {
    this.#middlewares.push(...middlewares);
    this.#entry = chain(this.#middlewares, this.#core);
  }

  /** Serves a route, inside its own middlewares, and shows it to the agents when its contract says so. */
  add(route: Route): void {
    const { keys, failures } = this.#context;
    const findRead = this.#dispatcher.findRead.bind(this.#dispatcher);
    const runner = new RouteRunner(route, { findRead, keys, failures });
    const link = new Link<RoutedExchange>((exchange) => runner.run(exchange), failures);

    this.#dispatcher.add(route, chain(route.contract.use ?? [], link));
    this.#tools.add(route);
  }

  /** Answers a request, and writes its line of the log. */
  async answer(received: Exchange, tracked: TrackedRequest): Promise<Response> {
    const { request } = received;
    const exchange = this.#dispatcher.prepare(received, tracked);

    if (this.#isMessage(exchange)) {
      tracked.matched(mcpPath);
    }

    const response = await compress(request, await this.#receiver.answer(exchange));

    addDefaultHeaders(exchange, response);
    this.#context.logger.served(response.status);

    return request.method === 'HEAD' ? new Response(null, response) : response;
  }

  // The entry points of the framework answer before the middlewares: a load balancer is never throttled.
  #receive(exchange: Exchange): Response | Promise<Response> {
    const { request, url } = exchange;
    const read = isRead(request) ? this.#context.entryPoints.get(barePath(url)) : undefined;

    return read === undefined ? this.#entry.answer(exchange) : read(exchange);
  }

  #isMessage({ url }: Exchange): boolean {
    return barePath(url) === mcpPath && this.#tools.isOpen;
  }

  // The middlewares of the application ran around the message: a call of a tool then goes straight to its route.
  #dispatch(exchange: Exchange): Response | Promise<Response> {
    return this.#isMessage(exchange) ? answerMcp(this.#mcpServer, exchange) : this.#dispatcher.answer(exchange);
  }

  // The lines of a tool name its own route, with the id of the message.
  #callTool(exchange: Exchange): Promise<Response> {
    const tracked = new TrackedRequest({ ...exchange, method: exchange.request.method });
    const prepared = this.#dispatcher.prepare(exchange, tracked);

    return this.#context.logger.during(tracked, () => this.#core.answer(prepared));
  }
}
