import type { z } from 'zod';

import { Cache, type SessionStore } from '../cache/index.ts';
import type { Config } from '../config/index.ts';
import { Database, type DatabaseDriver } from '../database/index.ts';
import { Uploads } from '../filesystem/index.ts';
import { IdempotencyKeys } from '../idempotency/index.ts';
import { type Job, type JobList, JobRegistry, type Jobs, type JobWorker } from '../jobs/index.ts';
import { safeLogger } from '../log/index.ts';
import { type McpServer, RouteTools } from '../mcp/index.ts';
import {
  type Exchange,
  flatten,
  type Middleware,
  openApiDocument,
  type Route,
  type RouteList,
} from '../routing/index.ts';
import type { Sessions } from '../session/index.ts';
import { type Seed, Seeder, Storage } from '../data/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import { limitBody } from './body.ts';
import { chain, Link } from './chain.ts';
import { compress } from './compress.ts';
import { Dispatcher } from './dispatcher.ts';
import { type EntryPoint, entryPointsOf } from './entry.ts';
import { answerError, logAccess, outageProblem } from './failure.ts';
import { addDefaultHeaders, logAnswer, receive } from './headers.ts';
import { answerMcp, mcpServer } from './mcp.ts';
import { isRead } from './probes.ts';
import { type ProblemRule, Problems } from './problems.ts';
import { type RoutedExchange, RouteRunner } from './runner.ts';
import { readSeeds, seedsFolder } from './seeds.ts';
import { SessionOpener } from './sessions.ts';
import { barePath, type Deprecation, Versions } from './version.ts';

/** Gives the routes of a module, for the versions that list it: `export function usersRoutes(app: App): RouteList`. */
export type Routes = (app: App) => RouteList;

/** Gives the handlers and the schedules of a domain, for `app.jobs`: `export function orderJobs(app: App): JobList`. */
export type JobHandlers = (app: App) => JobList;

/** An API: its settings, its tables, its cache, its uploads and its routes. Everything hangs off it. */
export class App {
  readonly config: Config;
  /** The database of `DATABASE_URL`, for its migrations and the queries of the project. */
  readonly database: Database;
  /** The tables of the models: `app.storage.table('users', User)`. */
  readonly storage: Storage;
  readonly cache: Cache;
  /** The files that the clients sent: `app.uploads.store(body.photo, 'avatars')`. */
  readonly uploads: Uploads;
  readonly #routes: Route[] = [];
  readonly #entryPoints: ReadonlyMap<string, EntryPoint>;
  readonly #dispatcher: Dispatcher;
  readonly #middlewares: Middleware[] = [];
  readonly #versions = new Versions();
  readonly #problems = new Problems();
  readonly #seeds: Seed[] = [];
  readonly #checks: (() => Promise<void>)[] = [];
  readonly #keys: IdempotencyKeys;
  readonly #jobs: JobRegistry;
  readonly #sessions: SessionOpener;
  readonly #tools = new RouteTools((exchange) => this.#core.answer(exchange));
  // What answers inside every middleware.
  readonly #core = this.#link((exchange) => this.#dispatch(exchange));
  readonly #receiver = this.#link((exchange) => this.#answer(exchange));
  readonly #mcpServer: McpServer<Exchange>;
  #entry = this.#core;

  /** Builds an API with its settings, and the drivers of the databases it uses besides SQLite. */
  constructor(config: Config, drivers: readonly DatabaseDriver[] = []) {
    this.config = { ...config, logger: safeLogger(config.logger) };
    this.database = new Database(config.databaseUrl, drivers, {
      maxConnections: config.databaseMaxConnections,
      timeouts: config.databaseTimeouts,
      readUrl: config.databaseReadUrl,
      onAccess: logAccess.bind(undefined, this.config.logger),
    });
    this.storage = new Storage(this.database);
    this.#keys = new IdempotencyKeys(this.database, config.idempotencyLifetime, this.config.logger);
    this.#jobs = new JobRegistry(this.database, this.config);
    this.cache = new Cache(config.cachePath);
    this.#sessions = new SessionOpener(config, this.cache);
    this.uploads = new Uploads(config.uploadPath);
    this.#mcpServer = mcpServer(this.config, this.#tools);
    this.#entryPoints = entryPointsOf(this);
    this.#dispatcher = new Dispatcher(this.#entryPoints);
  }

  /**
   * The sessions of the API, that hold the values of a schema: `app.sessions(z.object({ name: z.string() }))`. Two
   * kinds of session say theirs in their values, as `kind: z.literal('admin')`.
   */
  sessions<T>(values: z.ZodType<T>): Sessions<T> {
    return this.#sessions.open(values);
  }

  /**
   * Keeps the sessions in a store that several machines share, instead of the cache:
   * `app.sessionStore(new DatabaseSessions(app.database))`. Call it before the versions, whose routes open sessions:
   * it throws once `sessions` was called, as those would stay in the cache.
   */
  sessionStore(store: SessionStore): this {
    this.#sessions.keepIn(store);

    return this;
  }

  /** Every route, in the order of declaration. */
  get endpoints(): readonly Route[] {
    return this.#routes;
  }

  /** Runs the middlewares around every route, the first one outermost. */
  use(...middlewares: readonly Middleware[]): this {
    this.#middlewares.push(...middlewares);
    this.#entry = chain(this.#middlewares, this.#core);

    return this;
  }

  /**
   * Serves the routes of a version under its prefix, `/v1`, with a function for each module:
   * `app.version(1, usersRoutes, productsRoutes)`.
   */
  version(number: number, ...modules: readonly Routes[]): this {
    const { announce } = this.#versions.add(number);
    const routes = modules.map((routesOf) => routesOf(this));

    flatten(routes, `/v${String(number)}`, [announce]).forEach(this.#add.bind(this));

    return this;
  }

  /** Serves routes without a version, such as `/webhooks/stripe`: `app.routes(webhooksRoutes)`. */
  routes(...modules: readonly Routes[]): this {
    const routes = modules.map((routesOf) => routesOf(this));

    flatten(routes, '', []).forEach(this.#add.bind(this));

    return this;
  }

  /** Announces the end of a version on its responses: `app.deprecate(1, { since: new Date('2026-12-20') })`. */
  deprecate(number: number, deprecation: Deprecation): this {
    this.#versions.deprecate(number, deprecation);

    return this;
  }

  /**
   * Gives a service what enqueues its jobs: `new OrderService(app.storage, app.queue(receiptJob))`. The API does not
   * start when `jobs` has no handler for one of them.
   */
  queue<J extends readonly Job[]>(...jobs: J): Jobs<J[number]> {
    return this.#jobs.queue(jobs);
  }

  /** Declares the handlers and the schedules of the jobs, with a function for each domain: `app.jobs(orderJobs)`. */
  jobs(...domains: readonly JobHandlers[]): this {
    this.#jobs.handle(domains.flatMap((handlersOf) => handlersOf(this)));

    return this;
  }

  /** What runs the jobs, for `orbel jobs work` and the tests. */
  worker(): JobWorker {
    return this.#jobs.worker();
  }

  /**
   * Says how the errors of the domains are answered, so that a domain names neither HTTP nor Orbel:
   * `app.problems([OrderNotFound, 404], [OrderClosed, { status: 409, title: 'The order is closed' }])`. The client
   * reads the message of the error. A class also answers for those that extend it, unless they are listed.
   * `PreconditionFailed` and `PreconditionRequired` name the `412` and the `428` of Orbel.
   */
  problems(...rules: readonly ProblemRule[]): this {
    this.#problems.add(rules);

    return this;
  }

  /** Sets the only seeds that `orbel db seed` runs, in this order, in place of the files of `database/seeds`. */
  seeds(...seeds: readonly Seed[]): this {
    this.#seeds.push(...seeds);

    return this;
  }

  /**
   * Runs the seeds of `database/seeds`, in the order of the names of their files, and gives how many rows each table
   * received. When a row is refused, none is stored.
   */
  async seed(folder = seedsFolder): Promise<Readonly<Record<string, number>>> {
    return Seeder.run(this.storage, this.#seeds.length > 0 ? this.#seeds : await readSeeds(folder));
  }

  /**
   * Adds what the API needs besides its database: `app.checks(async () => { await queue.ping(); })`. The server does
   * not start when one throws, and `/ready` answers `503` for as long as it does, or takes more than 5 seconds.
   */
  checks(...checks: readonly (() => Promise<void>)[]): this {
    this.#checks.push(...checks);

    return this;
  }

  #add(route: Route): void {
    const runner = new RouteRunner(route, this.#dispatcher.findRead.bind(this.#dispatcher), this.#keys);
    const link = this.#link<RoutedExchange>((exchange) => runner.run(exchange));

    this.#dispatcher.add(route, chain(route.contract.use ?? [], link));
    this.#routes.push(route);
    this.#tools.add(route);
  }

  #link<E extends Exchange>(run: (exchange: E) => Response | Promise<Response>): Link<E> {
    return new Link(run, (exchange, error) =>
      answerError(this.config, exchange, outageProblem(this.database, this.#problems.of(error))),
    );
  }

  /** The OpenAPI 3.1 document of the routes. */
  openapi(): JsonSchema {
    return openApiDocument({ title: this.config.name, version: this.config.version }, this.#routes);
  }

  /**
   * Answers a request, sent by the IP address `peer`. It never rejects: an error is a response too. A server other than
   * the one of `run` gives no more bytes of a body than its `Content-Length` says.
   */
  async fetch(request: Request, peer = '127.0.0.1'): Promise<Response> {
    const started = performance.now();
    const exchange = this.#limit(
      receive(request, this.config.trustedProxies.clientAddress(peer, request.headers.get('X-Forwarded-For'))),
    );
    const response = await compress(request, await this.#receiver.answer(exchange));

    addDefaultHeaders(exchange, response);
    logAnswer(this.config, exchange, {
      status: response.status,
      milliseconds: Math.round(performance.now() - started),
    });

    return request.method === 'HEAD' ? new Response(null, response) : response;
  }

  // Before the middlewares, as one of them may read the body.
  #limit(exchange: Exchange): Exchange {
    const { request, url } = exchange;

    return request.body === null
      ? exchange
      : { ...exchange, request: limitBody(request, this.#dispatcher.largestBody(request, url)) };
  }

  // The entry points of the framework answer before the middlewares: a load balancer is never throttled.
  #answer(exchange: Exchange): Response | Promise<Response> {
    const { request, url } = exchange;
    const read = isRead(request) ? this.#entryPoints.get(barePath(url)) : undefined;

    return read === undefined ? this.#entry.answer(exchange) : read(exchange);
  }

  // The middlewares of the application ran around the message: a call of a tool then goes straight to its route.
  #dispatch(exchange: Exchange): Response | Promise<Response> {
    const isMessage = barePath(exchange.url) === '/mcp' && this.#tools.isOpen;

    return isMessage ? answerMcp(this.#mcpServer, exchange) : this.#dispatcher.answer(exchange);
  }

  /**
   * Throws when the database does not answer, has no table for the keys of the idempotent routes, for its jobs, its
   * sessions or its counts, or when one of the `checks` throws: a server that starts then stops at once.
   */
  async open(): Promise<void> {
    await this.database.ping();
    await this.#keys.check(this.#routes);
    await this.#jobs.check();
    await this.database.checkTables();
    await Promise.all(this.#checks.map((check) => check()));
  }

  /**
   * Deletes what has expired and that nothing reads again: the entries of the cache, the keys of the idempotent routes,
   * then the sessions and the counts that the database holds. `run` does it every hour; `orbel cache prune` does it for
   * an API that never stays up that long.
   */
  async prune(): Promise<void> {
    await this.cache.prune();
    await this.#keys.deleteExpired(this.#routes);
    await this.database.deleteExpired();
  }

  /** Closes the database, once the last request is answered. */
  close(): Promise<void> {
    return this.database.close();
  }
}
