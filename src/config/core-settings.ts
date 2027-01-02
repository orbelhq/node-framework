import { WrongSetting } from "./settings.ts";

export type Given = Readonly<Record<string, string | undefined>>;

const LARGEST_PORT = 65_535;
const DATABASE = /^(?:sqlite|mysql|postgresql):/;

/** Which program writes its logs, and which ones. */
export interface LogSettings {
  readonly service: {
    readonly name: string;
    readonly version: string;
    readonly environment: string;
  };
  readonly level: string;
  readonly hiddenFields: string;
}

/** Where the program answers, and who is in front of it. */
export interface ServerSettings {
  readonly isLocal: boolean;
  readonly port: number;
  readonly databaseUrl: string;
  /** The address of each proxy, or a range of them. */
  readonly trustedProxies: readonly string[];
}

export function logSettings(given: Given): LogSettings {
  return {
    service: {
      name: textOf(given, "SERVICE_NAME", "app"),
      version: textOf(given, "SERVICE_VERSION", "dev"),
      environment: textOf(given, "ENVIRONMENT", "production"),
    },
    level: textOf(given, "LOG_LEVEL", "info"),
    hiddenFields: textOf(given, "LOG_HIDDEN_FIELDS"),
  };
}

export function serverSettings(given: Given): ServerSettings {
  const isLocal = textOf(given, "ENVIRONMENT") === "local";

  return {
    isLocal,
    port: portIn(given),
    databaseUrl: databaseUrlIn(given),
    trustedProxies: trustedProxiesIn(given, isLocal),
  };
}

/** An empty text is the same as nothing. */
function textOf(given: Given, name: string, usual = ""): string {
  return given[name] || usual;
}

function required(given: Given, name: string, meaning: string): string {
  const value = textOf(given, name);

  if (value === "") {
    throw new WrongSetting(
      `${name} is missing. Give ${meaning} in an environment variable.`,
    );
  }

  return value;
}

function portIn(given: Given): number {
  const written = textOf(given, "PORT", "8000");
  const port = Number(written);
  const isWritten = Number.isInteger(port) && String(port) === written;

  if (!isWritten || port < 1 || port > LARGEST_PORT) {
    throw new WrongSetting(
      `PORT is a number from 1 to ${LARGEST_PORT}, not "${written}".`,
    );
  }

  return port;
}

/** The refusal does not quote it, because it holds a password. */
function databaseUrlIn(given: Given): string {
  const url = required(
    given,
    "DATABASE_URL",
    "the address of the database, such as sqlite:data/app.db,",
  );

  if (!DATABASE.test(url)) {
    throw new WrongSetting(
      "DATABASE_URL is wrong. It starts with sqlite:, mysql: or postgresql:.",
    );
  }

  return url;
}

function trustedProxiesIn(given: Given, isLocal: boolean): readonly string[] {
  const written = isLocal
    ? textOf(given, "TRUSTED_PROXIES", "none")
    : required(
        given,
        "TRUSTED_PROXIES",
        "the addresses of your proxies, such as 10.0.0.0/8, or none,",
      );

  return written === "none"
    ? []
    : written.split(",").map((address) => address.trim());
}
