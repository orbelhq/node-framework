import type { z } from 'zod';

import { Cache } from '../cache/index.ts';
import type { Config } from '../config/index.ts';
import type { Database, DatabaseDriver } from '../database/index.ts';
import { docsPage, docsScript } from '../docs/index.ts';
import { Uploads } from '../files/index.ts';
import { McpServer, RouteTools } from '../mcp/index.ts';
import { openApiDocument } from '../openapi/index.ts';
import { Problem } from '../problem/index.ts';
import {
  type AnyContext,
  type Exchange,
  type Match,
  type Middleware,
  readParams,
  type Route,
  Router,
  RouteTree,
} from '../routing/index.ts';
import { Sessions } from '../sessions/index.ts';
import { type Seed, Seeder, type Storage } from '../store/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import { chain, Link } from './chain.ts';
import { compress } from './compress.ts';
import { ContextReader } from './context.ts';
import { answerError } from './failure.ts';
import { addDefaultHeaders, requestId } from './headers.ts';
import { answerMcp } from './mcp.ts';
import { jsonResponse, toResponse } from './reply.ts';
import { databaseOf, storageOf } from './storage.ts';
import { type Deprecation, Version, versionedPath } from './version.ts';

/** A request whose route is found. */
interface RoutedExchange extends Exchange {
  readonly params: AnyContext['params'];
}

type RouteLink = Link<RoutedExchange>;

/** Declares the routes of a module in the version that lists it. */
export type Routes = (router: Router, app: App) => void;

/** An API: its settings, its tables, its cache, its uploads and its routes. Everything hangs off it. */
export class App {
  readonly config: Config;
  /** The tables of the models: `app.storage.table('users', User)`. */
  readonly storage: Storage;
  readonly cache: Cache;
  /** The files that the clients sent: `app.uploads.store(body.photo, 'avatars')`. */
  readonly uploads: Uploads;
  readonly #database: Database | undefined;
  readonly #routes: Route[] = [];
  readonly #tree = new RouteTree<RouteLink>();
  readonly #entryPoints: ReadonlyMap<string, () => Response>;
  readonly #middlewares: Middleware[] = [];
  readonly #versions = new Map<number, Version>();
  readonly #seeds: Seed[] = [];
  readonly #tools = new RouteTools((exchange) => this.#entry.answer(exchange));
  readonly #mcpEntry: Link<Exchange>;
  #entry: Link<Exchange>;

  /** Builds an API with its settings, and the drivers of the databases it uses besides SQLite. */
  constructor(config: Config, drivers: readonly DatabaseDriver[] = []) {
    this.config = config;
    this.#database = databaseOf(config, drivers);
    this.storage = storageOf(config, this.#database);
    this.cache = new Cache(config.cachePath);
    this.uploads = new Uploads(config.uploadPath);
    this.#entry = this.#link((exchange) => this.#dispatch(exchange));
    this.#mcpEntry = this.#mcpLink();
    this.#entryPoints = new Map([
      ['/health', () => uncached({ data: { status: 'ok' } })],
      ...(config.debug ? this.#debugEntryPoints() : []),
    ]);
  }

  /** The SQL database of `DATABASE_URL`, for the queries of the project. Throws without one. */
  get database(): Database {
    if (this.#database === undefined) {
      throw new TypeError('This API has no database: set DATABASE_URL, such as sqlite:storage/database.sqlite.');
    }

    return this.#database;
  }

  #debugEntryPoints(): readonly (readonly [path: string, read: () => Response])[] {
    return [
      ['/openapi.json', () => uncached(this.openapi())],
      ['/docs/client.js', docsScript],
      ['/docs', () => docsPage({ title: this.config.name, version: this.config.version }, this.#routes)],
    ];
  }

  /**
   * The sessions of the API, that hold the values of a schema: `app.sessions(z.object({ account: z.int() }))`. Two
   * kinds of session say theirs in their values: `z.object({ kind: z.literal('admin'), account: z.int() })`.
   */
  sessions<T>(values: z.ZodType<T>): Sessions<T> {
    const { sessionStore: store = this.cache, sessionLifetime: lifetime, sessionCookie: acceptsCookie } = this.config;

    return new Sessions(values, { store, lifetime, acceptsCookie });
  }

  /** Every route, in the order of declaration. */
  get routes(): readonly Route[] {
    return this.#routes;
  }

  /** Runs the middlewares around every route, the first one outermost. */
  use(...middlewares: readonly Middleware[]): void {
    this.#middlewares.push(...middlewares);
    this.#entry = chain(
      this.#middlewares,
      this.#link((exchange) => this.#dispatch(exchange)),
    );
  }

  /**
   * Declares the routes of a version, served under its prefix, `/v1`, with a function for each module:
   * `app.version(1, usersRoutes, productsRoutes)`.
   */
  version(number: number, ...modules: readonly Routes[]): void {
    if (this.#versions.has(number)) {
      throw new TypeError(`The version ${String(number)} is declared twice.`);
    }

    const version = new Version();
    const router = new Router(`/v${String(number)}` as '', { add: this.#add.bind(this), use: [version.announce] });

    this.#versions.set(number, version);
    modules.forEach((declare) => {
      declare(router, this);
    });
  }

  /** Announces the end of a version on its responses: `app.deprecate(1, { since: new Date('2026-12-20') })`. */
  deprecate(number: number, deprecation: Deprecation): void {
    const version = this.#versions.get(number);

    if (version === undefined) {
      throw new TypeError(`The version ${String(number)} is deprecated before it is declared.`);
    }

    version.deprecate(deprecation);
  }

  /** Adds the seeds of the modules, that `orbel db seed` runs in order. */
  addSeeds(...seeds: readonly Seed[]): void {
    this.#seeds.push(...seeds);
  }

  /** Runs the seeds, and gives how many rows each table received. It stops at the first row refused. */
  async seed(): Promise<Readonly<Record<string, number>>> {
    const seeder = new Seeder(this.storage);

    for (const fill of this.#seeds) {
      await fill(seeder);
    }

    return seeder.counts;
  }

  #add(route: Route): void {
    const context = new ContextReader(route);
    const endpoint = this.#link<RoutedExchange>(async ({ params, ...exchange }) =>
      answerRoute(route, await context.read(exchange, params)),
    );

    this.#tree.add(route, chain(route.contract.use ?? [], endpoint));
    this.#routes.push(route);
    this.#tools.add(route);
  }

  #mcpLink(): Link<Exchange> {
    const { name, version } = this.config;
    const server = new McpServer({ name, version }, this.#tools);

    return this.#link((exchange) => answerMcp(server, exchange));
  }

  #link<E extends Exchange>(run: (exchange: E) => Response | Promise<Response>): Link<E> {
    return new Link(run, answerError.bind(undefined, this.config));
  }

  /** The OpenAPI 3.1 document of the routes. */
  openapi(): JsonSchema {
    return openApiDocument({ title: this.config.name, version: this.config.version }, this.#routes);
  }

  /** Answers a request, sent by the IP address `peer`. It never rejects: an error is a response too. */
  async fetch(request: Request, peer = '127.0.0.1'): Promise<Response> {
    const started = performance.now();
    const exchange = this.#receive(request, peer);
    const response = await compress(request, await this.#answer(exchange));
    const { url, id } = exchange;

    addDefaultHeaders(exchange, response);
    this.config.logger.debug('request', {
      method: request.method,
      path: url.pathname,
      status: response.status,
      milliseconds: Math.round(performance.now() - started),
      id,
    });

    return request.method === 'HEAD' ? new Response(null, response) : response;
  }

  #receive(request: Request, peer: string): Exchange {
    const address = this.config.trustedProxies.clientAddress(peer, request.headers.get('X-Forwarded-For'));

    return { request, url: new URL(request.url), id: requestId(request.headers), address };
  }

  // The entry points of the framework answer before the middlewares: a load balancer is never throttled.
  #answer(exchange: Exchange): Response | Promise<Response> {
    const { request, url } = exchange;
    const read = isRead(request) ? this.#entryPoints.get(url.pathname) : undefined;

    return read === undefined ? this.#entryOf(url).answer(exchange) : read();
  }

  // The middlewares run around each call of a tool, as around its route, and not a second time around the message.
  #entryOf({ pathname }: URL): Link<Exchange> {
    return pathname === '/mcp' && this.#tools.isOpen ? this.#mcpEntry : this.#entry;
  }

  #dispatch(exchange: Exchange): Response | Promise<Response> {
    const path = versionedPath(exchange.request, exchange.url);
    const match = this.#tree.match(path);

    if (match === undefined) {
      throw new Problem(404, `No route matches ${JSON.stringify(path || '/')}.`);
    }

    return this.#route(exchange, match);
  }

  #route(exchange: Exchange, { endpoints, parts }: Match<RouteLink>): Response | Promise<Response> {
    const { method } = exchange.request;
    const endpoint = endpoints.get(method === 'HEAD' ? 'GET' : method);

    return endpoint
      ? endpoint.target.answer({ ...exchange, params: readParams(endpoint, parts) })
      : answerUnrouted(method, [...endpoints.keys()]);
  }

  /** Throws when the database does not answer: a server that starts then stops at once. */
  async open(): Promise<void> {
    await this.#database?.ping();
  }

  /** Closes the database, once the last request is answered. */
  async close(): Promise<void> {
    await this.#database?.close();
  }
}

async function answerRoute(route: Route, context: AnyContext): Promise<Response> {
  return toResponse(route, context, await route.handle(context));
}

function uncached(document: unknown): Response {
  return jsonResponse(JSON.stringify(document), { status: 200, headers: { 'Cache-Control': 'no-store' } });
}

function isRead({ method }: Request): boolean {
  return method === 'GET' || method === 'HEAD';
}

// The methods of a path: OPTIONS lists them, and a 405 does to any other method.
function answerUnrouted(method: string, methods: readonly string[]): Response {
  const head = methods.includes('GET') ? ['HEAD'] : [];
  const headers = { Allow: [...methods, ...head, 'OPTIONS'].sort().join(', ') };

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  throw new Problem(405, `The path does not answer ${method}.`, { headers });
}
