import { z } from 'zod';

import { check, FieldsReader, messageOf, objectSchemaOf } from '../validation/index.ts';
import { levels, Logger } from './logger.ts';
import { TrustedProxies } from './proxies.ts';

/** The settings of an API. A test writes the ones it needs; `loadConfig` reads them from the environment. */
export interface Config {
  /** The title of the OpenAPI document. */
  readonly name: string;
  /** The version of the OpenAPI document. */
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
  /** The most connections to the database that the process keeps open, `DATABASE_MAX_CONNECTIONS`. */
  readonly databaseMaxConnections: number;
  /** The folder of the cache, that holds the sessions too. */
  readonly cachePath: string;
  /** The folder of the files that the clients send. */
  readonly uploadPath: string;
  /** Seconds a session lasts. */
  readonly sessionLifetime: number;
  /** Seconds an idempotent route keeps an answer, `IDEMPOTENCY_LIFETIME`. */
  readonly idempotencyLifetime: number;
  /** Lets a browser send its session in a cookie: a request that changes something then needs `X-CSRF-Token`. */
  readonly sessionCookie: boolean;
  readonly logger: Logger;
  readonly trustedProxies: TrustedProxies;
}

// Names and addresses separated by commas, without a port: `api.example.com, 192.168.1.20`.
const hostList = /^[\w.:-]+(\s*,\s*[\w.:-]+)*$/;

// Where debug may start: a name that nobody foresaw, such as `prod`, never shows an internal error.
const debugEnvironments = ['local', 'development', 'testing'];

const Environment = z.object({
  APP_NAME: z.string().default('Orbel API'),
  APP_VERSION: z.string().default('1.0.0'),
  APP_ENV: z.string().default('production'),
  APP_DEBUG: z.boolean().default(false),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.int().min(0).max(65_535).default(8000),
  APP_HOSTS: z.string().regex(hostList).optional(),
  LOG_LEVEL: z.enum(levels).default('info'),
  DATABASE_URL: z.string().default('sqlite:storage/database.sqlite'),
  DATABASE_MAX_CONNECTIONS: z.int().min(1).default(25),
  CACHE_PATH: z.string().default('storage/cache'),
  UPLOAD_PATH: z.string().default('storage/uploads'),
  SESSION_LIFETIME: z.int().min(1).default(7200),
  IDEMPOTENCY_LIFETIME: z.int().min(1).default(86_400),
  SESSION_COOKIE: z.boolean().default(false),
  TRUSTED_PROXIES: z.string().optional(),
});

type Variables = Readonly<Record<string, string | undefined>>;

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

  return toConfig(values);
}

// A variable that is empty is not set.
function readVariables(environment: Variables): Readonly<Record<string, unknown>> {
  const fields = new FieldsReader(objectSchemaOf(Environment));

  return fields.read((name) => [environment[name] ?? ''].filter(Boolean));
}

function toConfig(values: z.infer<typeof Environment>): Config {
  return {
    name: values.APP_NAME,
    version: values.APP_VERSION,
    environment: values.APP_ENV,
    debug: values.APP_DEBUG && debugEnvironments.includes(values.APP_ENV),
    host: values.HOST,
    port: values.PORT,
    hosts: splitList(values.APP_HOSTS),
    databaseUrl: values.DATABASE_URL,
    databaseMaxConnections: values.DATABASE_MAX_CONNECTIONS,
    cachePath: values.CACHE_PATH,
    uploadPath: values.UPLOAD_PATH,
    sessionLifetime: values.SESSION_LIFETIME,
    idempotencyLifetime: values.IDEMPOTENCY_LIFETIME,
    sessionCookie: values.SESSION_COOKIE,
    logger: new Logger(values.LOG_LEVEL),
    trustedProxies: new TrustedProxies(splitList(values.TRUSTED_PROXIES)),
  };
}

/** The settings given, over the defaults of `loadConfig`: a server on this computer, without debug. */
export function createConfig(settings: Partial<Config> = {}): Config {
  return { ...loadConfig({}), ...settings };
}
