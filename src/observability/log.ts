import type { HiddenFields } from "./hidden-fields.ts";
import type { Level } from "./level.ts";
import type { Logger } from "./logger.ts";

/** Never a whole object: it could hold a secret. */
export type LogFields = Readonly<Record<string, string | number | boolean>>;

/** Notes a fact. The message never changes: the values go in the fields. */
export class Log {
  readonly #logger: Logger;
  readonly #hidden: HiddenFields;

  constructor(logger: Logger, hidden: HiddenFields) {
    this.#logger = logger;
    this.#hidden = hidden;
  }

  debug(event: string, message: string, fields: LogFields = {}): void {
    this.#write("debug", { event, message, fields });
  }

  info(event: string, message: string, fields: LogFields = {}): void {
    this.#write("info", { event, message, fields });
  }

  warn(event: string, message: string, fields: LogFields = {}): void {
    this.#write("warn", { event, message, fields });
  }

  error(event: string, message: string, fields: LogFields = {}): void {
    this.#write("error", { event, message, fields });
  }

  #write(level: Level, { event, message, fields }: Fact): void {
    if (!this.#logger.writes(level)) {
      return;
    }

    const shown = Object.entries(fields).map(
      ([name, value]) => [name, this.#hidden.hide(name, value)] as const,
    );

    this.#logger.write({
      level,
      event,
      message,
      fields: Object.fromEntries(shown),
    });
  }
}

interface Fact {
  readonly event: string;
  readonly message: string;
  readonly fields: LogFields;
}
