import type { z } from 'zod';

import { Cache, type SessionStore } from '../cache/index.ts';
import type { Config } from '../config/index.ts';
import { Database, type DatabaseDriver } from '../database/index.ts';
import { Uploads } from '../filesystem/index.ts';
import { IdempotencyKeys } from '../idempotency/index.ts';
import { type Job, type JobBoard, type JobList, JobRegistry, type Jobs, type JobWorker } from '../jobs/index.ts';
import { Log, type Logger } from '../log/index.ts';
import { flatten, type Middleware, openApiDocument, type Route, type RouteList } from '../routing/index.ts';
import type { Sessions } from '../session/index.ts';
import { type Seed, Seeder } from '../data/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import { type Domain, readDomains } from './domains.ts';
import { entryPointsOf } from './entry.ts';
import { Failures, logAccess } from './failure.ts';
import { Gate } from './gate.ts';
import { trackRequest } from './headers.ts';
import { OpenedDomains } from './opened.ts';
import { type ProblemRule, Problems } from './problems.ts';
import { readSeeds, seedsFolder } from './seeds.ts';
import { SessionOpener } from './sessions.ts';
import { type Deprecation, type Version, Versions } from './version.ts';

/** Gives the routes of a domain, that Orbel finds by its name: `export function usersRoutes(app: App): RouteList`. */
export type Routes = (app: App) => RouteList;

/** Gives the handlers and the schedules of a domain: `export function ordersJobs(app: App): JobList`. */
export type JobHandlers = (app: App) => JobList;

function openDatabase(config: Config, drivers: readonly DatabaseDriver[], logger: Log): Database {
  return new Database(config.databaseUrl, drivers, {
    maxConnections: config.databaseMaxConnections,
    timeouts: config.databaseTimeouts,
    readUrl: config.databaseReadUrl,
    onAccess: logAccess.bind(undefined, logger),
  });
}

/** The whole log of an API, for its server: a project has `app.logger`. */
export let logOf: (app: App) => Log;

/** Serves the domains of a project, the folders of its `src/`. Throws for a domain that would answer nobody. */
export let serveDomains: (app: App, source: string) => Promise<void>;

/** An API: its settings, its tables, its cache, its uploads and its routes. Everything hangs off it. */
export class App {
  readonly config: Config;
  /**
   * The database of `DATABASE_URL`: the routes hand it to a service, which writes its queries with Kysely:
   * `new UserService(app.database)`.
   */
  readonly database: Database;
  readonly cache: Cache;
  /** The files that the clients sent: `app.uploads.store(body.photo, 'avatars')`. */
  readonly uploads: Uploads;
  readonly #log: Log;
  readonly #routes: Route[] = [];
  readonly #gate: Gate;
  readonly #failures: Failures;
  readonly #versions = new Versions();
  readonly #problems = new Problems();
  readonly #seeds: Seed[] = [];
  readonly #checks: (() => Promise<void>)[] = [];
  readonly #keys: IdempotencyKeys;
  readonly #jobs: JobRegistry;
  readonly #sessions: SessionOpener;
  #pending: readonly string[] = [];

  static {
    logOf = (app) => app.#log;
    serveDomains = async (app, source) => {
      app.#serve(await readDomains(source));
    };
  }

  /** Builds an API with its settings, and the drivers of the databases it uses besides SQLite. */
  constructor(config: Config, drivers: readonly DatabaseDriver[] = []) {
    const logger = new Log(config);

    this.config = config;
    this.#log = logger;
    this.database = openDatabase(config, drivers, logger);
    this.#keys = new IdempotencyKeys(this.database, config.idempotencyLifetime, logger);
    this.#jobs = new JobRegistry(this.database, { ...config, logger });
    this.cache = new Cache(config.cachePath);
    this.#sessions = new SessionOpener(config, this.cache);
    this.uploads = new Uploads(config.uploadPath);
    this.#failures = new Failures({ config, logger, database: this.database, problems: this.#problems });
    this.#gate = new Gate({
      ...{ config, logger, keys: this.#keys, failures: this.#failures },
      entryPoints: entryPointsOf(this, this.#failures),
    });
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
   * `app.sessionStore(new DatabaseSessions(app.database))`. It throws once `sessions` was called.
   */
  sessionStore(store: SessionStore): this {
    this.#sessions.keepIn(store);

    return this;
  }

  /** The log: `app.logger.warn('the payment provider is slow', { provider: 'payments_api' })`. */
  get logger(): Logger {
    return this.#log;
  }

  /** Every route, in the order of declaration. */
  get endpoints(): readonly Route[] {
    return this.#routes;
  }

  /** Runs the middlewares around every route, the first one outermost. */
  use(...middlewares: readonly Middleware[]): this {
    this.#gate.use(middlewares);

    return this;
  }

  /** The entries of the domains that are not served, as their version is not open: `users.usersRoutesV2`. */
  get pending(): readonly string[] {
    return this.#pending;
  }

  /**
   * Opens the versions 1 to `last` to the domains: `app.versions(2)`. In each one, a domain answers with its last entry
   * until this version. Without this line, there is version 1.
   */
  versions(last: number): this {
    this.#versions.openTo(last);

    return this;
  }

  /**
   * Serves routes under the prefix of a version, `/v1`, for an API without domains, as a test has one:
   * `app.version(1, usersRoutes)`.
   */
  version(number: number, ...modules: readonly Routes[]): this {
    const routes = modules.map((routesOf) => routesOf(this));

    this.#mount(number, this.#versions.name(number), routes);

    return this;
  }

  /** Serves routes without a version, such as `/webhooks/stripe`: `app.routes(paymentsWebhooks)`. */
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
   * Gives a service what enqueues its jobs: `new OrderService(app.database, app.queue(receiptJob))`. The API does not
   * start when `jobs` has no handler for one of them.
   */
  queue<J extends readonly Job[]>(...jobs: J): Jobs<J[number]> {
    return this.#jobs.queue(jobs);
  }

  /** Declares handlers and schedules of jobs, beside those of the domains: `app.jobs(cleaningJobs)`. */
  jobs(...domains: readonly JobHandlers[]): this {
    this.#jobs.handle(domains.flatMap((handlersOf) => handlersOf(this)));

    return this;
  }

  /** What runs the jobs, for `orbel jobs work` and the tests. */
  worker(): JobWorker {
    return this.#jobs.worker();
  }

  /** What shows the jobs, for the commands `orbel jobs`. */
  board(): JobBoard {
    return this.#jobs.board();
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
    return Seeder.run(this.database, this.#seeds.length > 0 ? this.#seeds : await readSeeds(folder));
  }

  /**
   * Adds what the API needs besides its database: `app.checks(async () => { await queue.ping(); })`. The server does
   * not start when one throws, and `/ready` answers `503` for as long as it does, or takes more than 5 seconds.
   */
  checks(...checks: readonly (() => Promise<void>)[]): this {
    this.#checks.push(...checks);

    return this;
  }

  #serve(domains: readonly Domain[]): void {
    const opened = new OpenedDomains(this, domains, this.#versions);

    for (const [number, version] of this.#versions.opened) {
      this.#mount(number, version, opened.routesOf(number));
    }

    this.#pending = opened.pending;
    this.jobs(...opened.jobs);
  }

  #mount(number: number, { announce }: Version, routes: RouteList): void {
    flatten(routes, `/v${String(number)}`, [announce]).forEach(this.#add.bind(this));
  }

  #add(route: Route): void {
    this.#gate.add(route);
    this.#routes.push(route);
  }

  /** The OpenAPI 3.1 document of the routes. */
  openapi(): JsonSchema {
    return openApiDocument({ title: this.config.name, version: this.config.version }, this.#routes);
  }

  /**
   * Answers a request, sent by the IP address `peer`. It never rejects: an error is a response too. A server other than
   * the one of `run` gives no more bytes of a body than its `Content-Length` says.
   */
  fetch(request: Request, peer = '127.0.0.1', tracked = trackRequest(request)): Promise<Response> {
    const { id, trace } = tracked;
    const address = this.config.trustedProxies.clientAddress(peer, request.headers.get('X-Forwarded-For'));
    const exchange = { request, url: new URL(request.url), id, address, ...(trace !== null && { trace }) };

    return this.#log.during(tracked, () => this.#gate.answer(exchange, tracked));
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
    await Promise.all(this.#checks.map((check) => this.#failures.run(check)));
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
