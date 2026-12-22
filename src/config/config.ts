import { z } from 'zod';

import type { SessionStore } from '../cache/index.ts';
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
  /** Serves `/docs` and `/openapi.json`, and shows the message of internal errors. Never on a public server. */
  readonly debug: boolean;
  readonly host: string;
  readonly port: number;
  /** The folder of the tables, in JSON files. */
  readonly storagePath: string;
  /** The SQL database, such as `sqlite:storage/database.sqlite`, for its queries and for the tables if asked. */
  readonly databaseUrl: string | undefined;
  /** Keeps the tables in the database, that the migrations created, instead of JSON files. */
  readonly storesInDatabase: boolean;
  /** The folder of the cache, that holds the sessions too. */
  readonly cachePath: string;
  /** The folder of the files that the clients send. */
  readonly uploadPath: string;
  /** Seconds a session lasts. */
  readonly sessionLifetime: number;
  /** Lets a browser send its session in a cookie: a request that changes something then needs `X-CSRF-Token`. */
  readonly sessionCookie: boolean;
  /** Keeps the sessions instead of the cache. Several machines need one that they share, such as Redis. */
  readonly sessionStore?: SessionStore;
  readonly logger: Logger;
  readonly trustedProxies: TrustedProxies;
}

const Environment = z.object({
  APP_NAME: z.string().default('Orbel API'),
  APP_VERSION: z.string().default('1.0.0'),
  APP_ENV: z.string().default('production'),
  APP_DEBUG: z.boolean().default(false),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.int().min(0).max(65_535).default(8000),
  LOG_LEVEL: z.enum(levels).default('info'),
  STORAGE_PATH: z.string().default('storage/data'),
  STORAGE_DRIVER: z.enum(['json', 'database']).default('json'),
  DATABASE_URL: z.string().optional(),
  CACHE_PATH: z.string().default('storage/cache'),
  UPLOAD_PATH: z.string().default('storage/uploads'),
  SESSION_LIFETIME: z.int().min(1).default(7200),
  SESSION_COOKIE: z.boolean().default(false),
  TRUSTED_PROXIES: z.string().optional(),
});

type Variables = Readonly<Record<string, string | undefined>>;

function splitList(text: string): readonly string[] {
  return text.split(',').flatMap((entry) => entry.trim() || []);
}

/**
 * The settings of the environment, by default the one of the process; Node.js reads a `.env` file into it with
 * `--env-file`. Throws an error that names every wrong variable. `APP_DEBUG` is ignored unless `APP_ENV` is set to
 * another value than `production`.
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
    debug: values.APP_DEBUG && values.APP_ENV !== 'production',
    host: values.HOST,
    port: values.PORT,
    storagePath: values.STORAGE_PATH,
    storesInDatabase: values.STORAGE_DRIVER === 'database',
    databaseUrl: values.DATABASE_URL,
    cachePath: values.CACHE_PATH,
    uploadPath: values.UPLOAD_PATH,
    sessionLifetime: values.SESSION_LIFETIME,
    sessionCookie: values.SESSION_COOKIE,
    logger: new Logger(values.LOG_LEVEL),
    trustedProxies: new TrustedProxies(splitList(values.TRUSTED_PROXIES ?? '')),
  };
}

/** The settings given, over the defaults of `loadConfig`: a server on this computer, without debug. */
export function createConfig(settings: Partial<Config> = {}): Config {
  return { ...loadConfig({}), ...settings };
}
