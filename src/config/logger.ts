/** The levels of the log, from the most detailed. */
export const levels = ['debug', 'info', 'warn', 'error'] as const;

/** A level of the log. */
export type Level = (typeof levels)[number];

/** What a record adds to its message, such as `{ order: 3 }`. Never a secret. */
export type LogFields = Readonly<Record<string, unknown>>;

// JSON.stringify shows nothing of an error.
function describe(value: unknown): unknown {
  return value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value;
}

/** Writes each record as one line of JSON. */
export class Logger {
  readonly #lowest: number;
  readonly #write: (line: string) => unknown;

  /** Writes the level given and those above it, on the standard error by default. */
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
