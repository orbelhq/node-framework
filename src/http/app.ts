import type { z } from 'zod';

import { Cache, type SessionStore } from '../cache/index.ts';
import type { Config } from '../config/index.ts';
import { Database, type DatabaseDriver } from '../database/index.ts';
import { Uploads } from '../filesystem/index.ts';
import { IdempotencyKeys } from '../idempotency/index.ts';
import { type McpServer, RouteTools } from '../mcp/index.ts';
import { bodyOf, openApiDocument } from '../openapi/index.ts';
import { Problem } from '../problem/index.ts';
import {
  type Exchange,
  flatten,
  type Match,
  type Middleware,
  readParams,
  type Route,
  type RouteList,
  RouteTree,
} from '../routing/index.ts';
import { Sessions } from '../session/index.ts';
import { type Seed, Seeder, Storage } from '../data/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import { chain, Link } from './chain.ts';
import { compress } from './compress.ts';
import { type EntryPoint, entryPointsOf } from './entry.ts';
import { answerError, outageProblem } from './failure.ts';
import { addDefaultHeaders, logAnswer, receive } from './headers.ts';
import { answerMcp, mcpServer } from './mcp.ts';
import { isRead } from './probes.ts';
import { type ProblemRule, Problems } from './problems.ts';
import { answerUnrouted } from './reply.ts';
import { type RoutedExchange, RouteRunner } from './runner.ts';
import { checkVersion, type Deprecation, Version, versionedPath } from './version.ts';

/** A route, with its middlewares around it. */
interface Endpoint {
  readonly route: Route;
  /** The media type of its body. */
  readonly accepts: string | undefined;
  readonly link: Link<RoutedExchange>;
}

/** Gives the routes of a module, for the versions that list it: `export function usersRoutes(app: App): RouteList`. */
export type Routes = (app: App) => RouteList;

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
  readonly #tree = new RouteTree<Endpoint>();
  readonly #entryPoints: ReadonlyMap<string, EntryPoint>;
  readonly #middlewares: Middleware[] = [];
  readonly #versions = new Map<number, Version>();
  readonly #problems = new Problems();
  readonly #seeds: Seed[] = [];
  readonly #checks: (() => Promise<void>)[] = [];
  readonly #keys: IdempotencyKeys;
  readonly #tools = new RouteTools((exchange) => this.#dispatcher.answer(exchange));
  readonly #dispatcher = this.#link((exchange) => this.#dispatch(exchange));
  readonly #receiver = this.#link((exchange) => this.#answer(exchange));
  readonly #mcpServer: McpServer<Exchange>;
  #entry = this.#dispatcher;
  #sessionStore: SessionStore;

  /** Builds an API with its settings, and the drivers of the databases it uses besides SQLite. */
  constructor(config: Config, drivers: readonly DatabaseDriver[] = []) {
    this.config = config;
    this.database = new Database(config.databaseUrl, drivers, config.databaseMaxConnections);
    this.storage = new Storage(this.database);
    this.#keys = new IdempotencyKeys(this.database, config.idempotencyLifetime);
    this.cache = new Cache(config.cachePath);
    this.#sessionStore = this.cache;
    this.uploads = new Uploads(config.uploadPath);
    this.#mcpServer = mcpServer(config, this.#tools);
    this.#entryPoints = entryPointsOf(this);
  }

  /**
   * The sessions of the API, that hold the values of a schema: `app.sessions(z.object({ name: z.string() }))`. Two
   * kinds of session say theirs in their values, as `kind: z.literal('admin')`.
   */
  sessions<T>(values: z.ZodType<T>): Sessions<T> {
    const { sessionLifetime: lifetime, sessionCookie: acceptsCookie } = this.config;

    return new Sessions(values, { store: this.#sessionStore, lifetime, acceptsCookie });
  }

  /**
   * Keeps the sessions in a store that several machines share, instead of the cache:
   * `app.sessionStore(new DatabaseSessions(app.database))`. Call it before the versions, whose routes open sessions.
   */
  sessionStore(store: SessionStore): this {
    this.#sessionStore = store;

    return this;
  }

  /** Every route, in the order of declaration. */
  get endpoints(): readonly Route[] {
    return this.#routes;
  }

  /** Runs the middlewares around every route, the first one outermost. */
  use(...middlewares: readonly Middleware[]): this {
    this.#middlewares.push(...middlewares);
    this.#entry = chain(this.#middlewares, this.#dispatcher);

    return this;
  }

  /**
   * Serves the routes of a version under its prefix, `/v1`, with a function for each module:
   * `app.version(1, usersRoutes, productsRoutes)`.
   */
  version(number: number, ...modules: readonly Routes[]): this {
    checkVersion(number, this.#versions);

    const version = new Version();
    const routes = modules.map((routesOf) => routesOf(this));

    this.#versions.set(number, version);
    flatten(routes, `/v${String(number)}`, [version.announce]).forEach(this.#add.bind(this));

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
    const version = this.#versions.get(number);

    if (version === undefined) {
      throw new TypeError(`The version ${String(number)} is deprecated before it is declared.`);
    }

    version.deprecate(deprecation);

    return this;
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

  /** Adds the seeds of the modules, that `orbel db seed` runs in order. */
  seeds(...seeds: readonly Seed[]): this {
    this.#seeds.push(...seeds);

    return this;
  }

  /** Runs the seeds, and gives how many rows each table received. When a row is refused, none is stored. */
  seed(): Promise<Readonly<Record<string, number>>> {
    return Seeder.run(this.storage, this.#seeds);
  }

  /**
   * Adds what the API needs besides its database: `app.checks(async () => { await queue.ping(); })`. The server does
   * not start when one throws, and `/ready` answers `503` for as long as it does.
   */
  checks(...checks: readonly (() => Promise<void>)[]): this {
    this.#checks.push(...checks);

    return this;
  }

  #add(route: Route): void {
    const runner = new RouteRunner(route, this.#findRead.bind(this), this.#keys);
    const link = this.#link<RoutedExchange>((exchange) => runner.run(exchange));

    this.#tree.add(route, { route, accepts: bodyOf(route)?.type, link: chain(route.contract.use ?? [], link) });
    this.#routes.push(route);
    this.#tools.add(route);
  }

  #link<E extends Exchange>(run: (exchange: E) => Response | Promise<Response>): Link<E> {
    return new Link(run, (exchange, error) =>
      answerError(this.config, exchange, outageProblem(this.database.driver, this.#problems.of(error))),
    );
  }

  /** The OpenAPI 3.1 document of the routes. */
  openapi(): JsonSchema {
    return openApiDocument({ title: this.config.name, version: this.config.version }, this.#routes);
  }

  /** Answers a request, sent by the IP address `peer`. It never rejects: an error is a response too. */
  async fetch(request: Request, peer = '127.0.0.1'): Promise<Response> {
    const started = performance.now();
    const exchange = receive(
      request,
      this.config.trustedProxies.clientAddress(peer, request.headers.get('X-Forwarded-For')),
    );
    const response = await compress(request, await this.#receiver.answer(exchange));

    addDefaultHeaders(exchange, response);
    logAnswer(this.config, exchange, {
      status: response.status,
      milliseconds: Math.round(performance.now() - started),
    });

    return request.method === 'HEAD' ? new Response(null, response) : response;
  }

  // The entry points of the framework answer before the middlewares: a load balancer is never throttled.
  #answer(exchange: Exchange): Response | Promise<Response> {
    const { request, url } = exchange;
    const read = isRead(request) ? this.#entryPoints.get(url.pathname) : undefined;

    return read === undefined ? this.#entry.answer(exchange) : read(exchange);
  }

  // The middlewares of the application ran around the message: a call of a tool then goes straight to its route.
  #dispatch(exchange: Exchange): Response | Promise<Response> {
    const isMessage = exchange.url.pathname === '/mcp' && this.#tools.isOpen;

    return isMessage ? answerMcp(this.#mcpServer, exchange) : this.#find(exchange);
  }

  #find(exchange: Exchange): Response | Promise<Response> {
    const { request, url } = exchange;
    const match = this.#tree.match(versionedPath(request, url));

    return match === undefined ? this.#answerMissing(exchange) : this.#route(exchange, match);
  }

  // An entry point answers a GET alone, unless a route of the project takes another method of its path.
  #answerMissing({ request, url }: Exchange): Response {
    if (this.#entryPoints.has(url.pathname)) {
      return answerUnrouted(request.method, ['GET']);
    }

    throw new Problem(404, `No route matches ${JSON.stringify(url.pathname)}.`);
  }

  #findRead(request: Request, url: URL): Route | undefined {
    return this.#tree.match(versionedPath(request, url))?.endpoints.get('GET')?.target.route;
  }

  #route(exchange: Exchange, { endpoints, parts }: Match<Endpoint>): Response | Promise<Response> {
    const { method } = exchange.request;
    const endpoint = endpoints.get(method === 'HEAD' ? 'GET' : method);

    return endpoint
      ? endpoint.target.link.answer({ ...exchange, params: readParams(endpoint, parts) })
      : answerUnrouted(method, [...endpoints.keys()], endpoints.get('PATCH')?.target.accepts);
  }

  /**
   * Throws when the database does not answer, has no table for the keys of the idempotent routes, or when one of the
   * `checks` throws: a server that starts then stops at once.
   */
  async open(): Promise<void> {
    await this.database.ping();
    await this.#keys.check(this.#routes);
    await Promise.all(this.#checks.map((check) => check()));
  }

  /**
   * Deletes what has expired and that nothing reads again: the entries of the cache, then the keys of the idempotent
   * routes. `run` does it every hour; `orbel cache prune` does it for an API that never stays up that long.
   */
  async prune(): Promise<void> {
    await this.cache.prune();

    if (this.#routes.some(({ contract }) => contract.idempotent)) {
      await this.#keys.deleteExpired();
    }
  }

  /** Closes the database, once the last request is answered. */
  close(): Promise<void> {
    return this.database.close();
  }
}
