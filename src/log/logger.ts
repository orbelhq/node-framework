import { describeError, withoutValues } from './errors.ts';

/** The levels of the log, from the most detailed. */
export const levels = ['debug', 'info', 'warn', 'error'] as const;

/** A level of the log. */
export type Level = (typeof levels)[number];

/** What a record adds to its message, such as `{ order: 3 }`. Never a secret. */
export type LogFields = Readonly<Record<string, unknown>>;

// JSON.stringify shows nothing of an error.
function describe(value: unknown): unknown {
  return value instanceof Error ? describeError(value) : value;
}

type Write = (message: string, fields?: LogFields) => void;

/**
 * Where an API writes its log: `new Logger('info')`, `console`, or the one that the project already uses. It is called
 * with the message, then the fields: wrap one that takes the fields first, such as pino.
 */
export interface Logger {
  readonly debug: Write;
  readonly info: Write;
  readonly warn: Write;
  readonly error: Write;
}

class JsonLogger implements Logger {
  readonly #lowest: number;
  readonly #write: (line: string) => unknown;

  constructor(level: Level, write: (line: string) => unknown = (line) => process.stderr.write(line)) {
    this.#lowest = levels.indexOf(level);
    this.#write = write;
  }

  debug(message: string, fields?: LogFields): void {
    this.#log('debug', message, fields);
  }

  info(message: string, fields?: LogFields): void {
    this.#log('info', message, fields);
  }

  warn(message: string, fields?: LogFields): void {
    this.#log('warn', message, fields);
  }

  error(message: string, fields?: LogFields): void {
    this.#log('error', message, fields);
  }

  #log(level: Level, message: string, fields: LogFields = {}): void {
    if (levels.indexOf(level) < this.#lowest) {
      return;
    }

    const record = { time: new Date().toISOString(), level, message, ...fields };

    this.#write(`${JSON.stringify(record, (_key, value: unknown) => describe(value))}\n`);
  }
}

/**
 * Writes each record as one line of JSON: those of the level given and above it, on the standard error unless `write`
 * says otherwise.
 */
export const Logger: new (level: Level, write?: (line: string) => unknown) => Logger = JsonLogger;

function safeFields(fields: LogFields): LogFields {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, withoutValues(value)]));
}

function safely(logger: Logger, level: Level): Write {
  return (message, fields) => {
    logger[level](message, ...(fields === undefined ? [] : [safeFields(fields)]));
  };
}

/**
 * The same log, whose fields are never an error that holds the value that a database refused, whatever the logger of
 * the project writes. Only `Logger` looks for the errors that are inside another field.
 */
export function safeLogger(logger: Logger): Logger {
  return {
    debug: safely(logger, 'debug'),
    info: safely(logger, 'info'),
    warn: safely(logger, 'warn'),
    error: safely(logger, 'error'),
  };
}
