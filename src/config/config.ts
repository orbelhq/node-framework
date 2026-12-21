import { boolean, type Infer, integer, messagesByField, object, oneOf, string } from '../schema/index.ts';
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
  /** The SQLite file, or `:memory:`. */
  readonly databasePath: string;
  readonly logger: Logger;
  readonly trustedProxies: TrustedProxies;
}

const Environment = object({
  APP_NAME: string().default('Orbel API'),
  APP_VERSION: string().default('1.0.0'),
  APP_ENV: string().default('production'),
  APP_DEBUG: boolean().default(false),
  HOST: string().default('127.0.0.1'),
  PORT: integer().min(0).max(65_535).default(8000),
  LOG_LEVEL: oneOf(...levels).default('info'),
  DATABASE_PATH: string().default('storage/database.sqlite'),
  TRUSTED_PROXIES: string().optional(),
});

function splitList(text: string): readonly string[] {
  return text.split(',').flatMap((entry) => entry.trim() || []);
}

/**
 * The settings of the environment, by default the one of the process; Node.js reads a `.env` file into it with
 * `--env-file`. Throws an error that names every wrong variable. `APP_DEBUG` is ignored unless `APP_ENV` is set to
 * another value than `production`.
 */
export function loadConfig(environment: Readonly<Record<string, string | undefined>> = process.env): Config {
  const outcome = Environment.check(Environment.readFields((name) => [environment[name] ?? ''].filter(Boolean)));

  if ('issues' in outcome) {
    throw new TypeError(Object.values(messagesByField(outcome.issues)).flat().join(' '));
  }

  return toConfig(outcome.value);
}

function toConfig(values: Infer<typeof Environment>): Config {
  return {
    name: values.APP_NAME,
    version: values.APP_VERSION,
    environment: values.APP_ENV,
    debug: values.APP_DEBUG && values.APP_ENV !== 'production',
    host: values.HOST,
    port: values.PORT,
    databasePath: values.DATABASE_PATH,
    logger: new Logger(values.LOG_LEVEL),
    trustedProxies: new TrustedProxies(splitList(values.TRUSTED_PROXIES ?? '')),
  };
}

/** The settings given, over the defaults of `loadConfig`: a server on this computer, without debug. */
export function createConfig(settings: Partial<Config> = {}): Config {
  return { ...loadConfig({}), ...settings };
}
