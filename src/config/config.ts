import { z } from 'zod';

import { type Level, levels } from '../log/index.ts';
import { check, FieldsReader, messageOf, objectSchemaOf } from '../validation/index.ts';
import { TrustedProxies } from './proxies.ts';

/** The variables of an environment, by their name. */
export type Variables = Readonly<Record<string, string | undefined>>;

/** How long the server waits, in seconds, so that a slow client cannot hold a connection forever. */
export interface Timeouts {
  /** For the headers of a request, `READ_HEADER_TIMEOUT`. */
  readonly readHeader: number;
  /** For the whole request, its body included, `READ_TIMEOUT`. */
  readonly read: number;
  /** For the handler and its answer, `WRITE_TIMEOUT`. */
  readonly write: number;
  /** For the next request of a connection, `IDLE_TIMEOUT`. */
  readonly idle: number;
  /**
   * For the requests in flight once the server stops, `SHUTDOWN_TIMEOUT`: give the orchestrator that stops the process
   * a little more.
   */
  readonly shutdown: number;
}

/**
 * How long a request waits for the database, in seconds, so that a slow or a frozen one does not hold the API. SQLite,
 * in the process, has the first limit alone.
 */
export interface DatabaseTimeouts {
  /** For a connection, `DATABASE_ACQUIRE_TIMEOUT`. */
  readonly acquire: number;
  /** For the answer of a query, and between two queries of a transaction, `DATABASE_TIMEOUT`. */
  readonly query: number;
}

/** The time that `DATABASE_ACQUIRE_TIMEOUT` and `DATABASE_TIMEOUT` have by default. */
export const databaseTimeouts: DatabaseTimeouts = { acquire: 5, query: 30 };

/** The settings of an API. A test writes the ones it needs; `loadConfig` reads them from the environment. */
export interface Config {
  /** The title of the OpenAPI document, and the `service` of the log, `APP_NAME`: 100 characters at most. */
  readonly name: string;
  /** The version of the OpenAPI document, and the one of the log, `APP_VERSION`: 100 characters at most. */
  readonly version: string;
  /** Where the API runs: `production` unless `APP_ENV` says otherwise. */
  readonly environment: string;
  /**
   * Counts in `local`, `development` and `testing` only. Serves `/docs` and `/openapi.json`, and shows the message of
   * internal errors. Never on a public server.
   */
  readonly debug: boolean;
  readonly host: string;
  readonly port: number;
  /** The hosts that the API answers, besides this computer. Without one, any host is answered out of debug. */
  readonly hosts: readonly string[];
  /** The database of the tables: `sqlite:storage/database.sqlite`, a file, unless `DATABASE_URL` says otherwise. */
  readonly databaseUrl: string;
  /**
   * A replica of the database, `DATABASE_READ_URL`, on a server of the same kind, that `app.storage.replica` reads.
   * Without one, it reads the database.
   */
  readonly databaseReadUrl?: string | undefined;
  /**
   * The most connections to the database that the process keeps open, `DATABASE_MAX_CONNECTIONS`, and as many to its
   * replica.
   */
  readonly databaseMaxConnections: number;
  /** How long a request waits for the database, in seconds: `DATABASE_ACQUIRE_TIMEOUT` and `DATABASE_TIMEOUT`. */
  readonly databaseTimeouts: DatabaseTimeouts;
  /** The folder of the cache, that holds the sessions too. */
  readonly cachePath: string;
  /** The folder of the files that the clients send. */
  readonly uploadPath: string;
  /** Seconds a session lasts. */
  readonly sessionLifetime: number;
  /** Seconds an idempotent route keeps an answer, `IDEMPOTENCY_LIFETIME`. */
  readonly idempotencyLifetime: number;
  /** How many times a background job is tried, `JOB_MAX_ATTEMPTS`, unless it says otherwise. */
  readonly jobMaxAttempts: number;
  /** Seconds a background job may run before another process takes it, `JOB_LEASE`, unless it says otherwise. */
  readonly jobLease: number;
  /** Milliseconds that a worker without a job sleeps at most before it looks again, `JOB_POLL_INTERVAL`. */
  readonly jobPollInterval: number;
  /** Lets a browser send its session in a cookie: a request that changes something then needs `X-CSRF-Token`. */
  readonly sessionCookie: boolean;
  readonly timeouts: Timeouts;
  /** The lowest level of the lines of the log, `LOG_LEVEL`. */
  readonly logLevel: Level;
  /** The level of the line that each request writes, `ACCESS_LOG_LEVEL`: `debug`, so that production has none. */
  readonly accessLevel: Level;
  /** Receives each line of the log, whole and ended by a line feed: the standard error by default. */
  readonly writeLog: (line: string) => unknown;
  readonly trustedProxies: TrustedProxies;
  /**
   * The variables that `loadConfig` read, without the empty ones, where a project finds its own settings, such as the
   * address of a payment service: `app.config.variables['PAYMENTS_URL']`. A test gives its own, and has none otherwise.
   */
  readonly variables: Variables;
}

// Names and addresses separated by commas, without a port: `api.example.com, 192.168.1.20`.
const hostList = /^[\w.:-]+(\s*,\s*[\w.:-]+)*$/;

// Where a developer works: a name that nobody foresaw, such as `prod`, is a server.
const developments = ['local', 'development', 'testing'];

/**
 * Whether `APP_ENV` is `local`, `development` or `testing`: there alone `APP_DEBUG` counts, and `orbel db reset` may
 * erase the database.
 */
export function isDevelopment({ environment }: Pick<Config, 'environment'>): boolean {
  return developments.includes(environment);
}

// The longest delay that a timer of Node.js counts is 2^31 - 1 milliseconds.
const Seconds = z.int().min(1).max(2_147_483);

// A day: the databases read these delays in milliseconds, in 32 bits.
const DatabaseSeconds = z.int().min(1).max(86_400);

/** The most that a column INTEGER holds. */
export const largestInteger = 2_147_483_647;

// Each line of the log holds them.
const Label = z
  .string()
  .max(100)
  .regex(/^\P{Cc}+$/u);

const Environment = z.object({
  APP_NAME: Label.default('Orbel API'),
  APP_VERSION: Label.default('1.0.0'),
  APP_ENV: Label.default('production'),
  APP_DEBUG: z.boolean().default(false),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.int().min(0).max(65_535).default(8000),
  APP_HOSTS: z.string().regex(hostList).optional(),
  LOG_LEVEL: z.enum(levels).default('info'),
  ACCESS_LOG_LEVEL: z.enum(levels).default('debug'),
  DATABASE_URL: z.string().default('sqlite:storage/database.sqlite'),
  DATABASE_READ_URL: z.string().optional(),
  DATABASE_MAX_CONNECTIONS: z.int().min(1).default(25),
  DATABASE_ACQUIRE_TIMEOUT: DatabaseSeconds.default(databaseTimeouts.acquire),
  DATABASE_TIMEOUT: DatabaseSeconds.default(databaseTimeouts.query),
  CACHE_PATH: z.string().default('storage/cache'),
  UPLOAD_PATH: z.string().default('storage/uploads'),
  SESSION_LIFETIME: z.int().min(1).default(7200),
  IDEMPOTENCY_LIFETIME: z.int().min(1).default(86_400),
  JOB_MAX_ATTEMPTS: z.int().min(1).max(largestInteger).default(10),
  JOB_LEASE: z.int().min(1).default(300),
  JOB_POLL_INTERVAL: z.int().min(10).max(10_000).default(250),
  SESSION_COOKIE: z.boolean().default(false),
  READ_HEADER_TIMEOUT: Seconds.default(10),
  READ_TIMEOUT: Seconds.default(60),
  WRITE_TIMEOUT: Seconds.default(60),
  IDLE_TIMEOUT: Seconds.default(120),
  SHUTDOWN_TIMEOUT: Seconds.default(10),
  TRUSTED_PROXIES: z.string().optional(),
});

function splitList(text = ''): readonly string[] {
  return text.split(',').flatMap((entry) => entry.trim() || []);
}

/**
 * The settings of the environment, by default the one of the process; Node.js reads a `.env` file into it with
 * `--env-file`. Throws an error that names every wrong variable. `APP_DEBUG` is ignored unless `APP_ENV` is `local`,
 * `development` or `testing`.
 */
export function loadConfig(environment: Variables = process.env): Config {
  const { success, data: values, error } = check(Environment, readVariables(environment));

  if (!success) {
    throw new TypeError(messageOf(error));
  }

  return { ...toConfig(values), variables: withoutEmpty(environment) };
}

function withoutEmpty(environment: Variables): Variables {
  return Object.fromEntries(Object.entries(environment).filter(([, value]) => value));
}

// A variable that is empty is not set.
function readVariables(environment: Variables): Readonly<Record<string, unknown>> {
  const fields = new FieldsReader(objectSchemaOf(Environment));

  return fields.read((name) => [environment[name] ?? ''].filter(Boolean));
}

type Values = z.infer<typeof Environment>;

function serverSettings(values: Values): Pick<Config, 'host' | 'port' | 'hosts' | 'timeouts' | 'trustedProxies'> {
  return {
    host: values.HOST,
    port: values.PORT,
    hosts: splitList(values.APP_HOSTS),
    timeouts: {
      readHeader: values.READ_HEADER_TIMEOUT,
      read: values.READ_TIMEOUT,
      write: values.WRITE_TIMEOUT,
      idle: values.IDLE_TIMEOUT,
      shutdown: values.SHUTDOWN_TIMEOUT,
    },
    trustedProxies: new TrustedProxies(splitList(values.TRUSTED_PROXIES)),
  };
}

function databaseSettings(
  values: Values,
): Pick<Config, 'databaseUrl' | 'databaseReadUrl' | 'databaseMaxConnections' | 'databaseTimeouts'> {
  return {
    databaseUrl: values.DATABASE_URL,
    databaseReadUrl: values.DATABASE_READ_URL,
    databaseMaxConnections: values.DATABASE_MAX_CONNECTIONS,
    databaseTimeouts: { acquire: values.DATABASE_ACQUIRE_TIMEOUT, query: values.DATABASE_TIMEOUT },
  };
}

function logSettings(values: Values): Pick<Config, 'logLevel' | 'accessLevel' | 'writeLog'> {
  return {
    logLevel: values.LOG_LEVEL,
    accessLevel: values.ACCESS_LOG_LEVEL,
    writeLog: (line) => process.stderr.write(line),
  };
}

function toConfig(values: Values): Omit<Config, 'variables'> {
  return {
    name: values.APP_NAME,
    version: values.APP_VERSION,
    environment: values.APP_ENV,
    debug: values.APP_DEBUG && isDevelopment({ environment: values.APP_ENV }),
    ...serverSettings(values),
    ...databaseSettings(values),
    cachePath: values.CACHE_PATH,
    uploadPath: values.UPLOAD_PATH,
    sessionLifetime: values.SESSION_LIFETIME,
    idempotencyLifetime: values.IDEMPOTENCY_LIFETIME,
    jobMaxAttempts: values.JOB_MAX_ATTEMPTS,
    jobLease: values.JOB_LEASE,
    jobPollInterval: values.JOB_POLL_INTERVAL,
    sessionCookie: values.SESSION_COOKIE,
    ...logSettings(values),
  };
}

/** The settings given, over the defaults of `loadConfig`: a server on this computer, without debug. */
export function createConfig(settings: Partial<Config> = {}): Config {
  return { ...loadConfig({}), ...settings };
}
