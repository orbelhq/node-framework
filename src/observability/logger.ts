import { AsyncLocalStorage } from "node:async_hooks";
import { exceptionFields } from "./exception-fields.ts";
import { jsonLine } from "./json-line.ts";
import { type Level, reaches } from "./level.ts";
import type { Output } from "./output.ts";
import type { TraceContext } from "./trace-context.ts";

export type Fields = Readonly<Record<string, unknown>>;

export interface LogRecord {
  readonly level: Level;
  readonly event: string;
  readonly message: string;
  readonly fields: Fields;
}

/** Which program writes, in which version and where. */
export interface Service {
  readonly name: string;
  readonly version: string;
  readonly environment: string;
}

/** What each line says while one request, event or task runs. */
export interface Context {
  readonly requestId?: string;
  readonly trace?: TraceContext;
  readonly userId?: string;
}

/** Writes one line for each fact, with the request that is running. */
export class Logger {
  readonly #output: Output;
  readonly #service: Fields;
  readonly #lowest: Level;
  readonly #context = new AsyncLocalStorage<Context>();

  constructor(output: Output, service: Service, lowest: Level = "info") {
    this.#output = output;
    this.#service = {
      "service.name": service.name,
      "service.version": service.version,
      "deployment.environment.name": service.environment,
    };
    this.#lowest = lowest;
  }

  writes(level: Level): boolean {
    return reaches(level, this.#lowest);
  }

  /** The names of the core come first, so that no field can replace them. */
  write({ level, event, message, fields }: LogRecord): void {
    if (!this.writes(level)) {
      return;
    }

    const own = {
      timestamp: new Date().toISOString(),
      level,
      message,
      "event.name": event,
      ...this.#service,
      ...contextFields(this.#context.getStore()),
    };
    const others = Object.entries(fields).filter(
      ([name]) => !Object.hasOwn(own, name),
    );

    this.#output.write(jsonLine([...Object.entries(own), ...others]));
  }

  /** Once, where nobody else can deal with the error (O4). */
  exception(thrown: unknown): void {
    this.write({
      level: "error",
      event: "exception",
      message: "Something failed",
      fields: exceptionFields(thrown),
    });
  }

  /** Until the work ends, and never for another one that runs meanwhile. */
  withContext<Result>(context: Context, work: () => Result): Result {
    return this.#context.run({ ...this.#context.getStore(), ...context }, work);
  }

  async close(): Promise<void> {
    await this.#output.close();
  }
}

function contextFields({ requestId, trace, userId }: Context = {}): Fields {
  const names = [
    ["request_id", requestId],
    ["trace_id", trace?.id],
    ["span_id", trace?.span],
    ["user.id", userId],
  ] as const;

  return Object.fromEntries(names.filter(([, value]) => value !== undefined));
}
