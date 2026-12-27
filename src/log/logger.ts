import { AsyncLocalStorage } from 'node:async_hooks';

import { displayOf } from './display.ts';
import type { LogFields } from './fields.ts';
import { type LogEvent, logLine, type Origin, type Service } from './line.ts';
import { type Caught, originOf } from './origin.ts';
import type { TrackedRequest } from './request.ts';

/** The levels of the log, from the most detailed. */
export const levels = ['debug', 'info', 'warning', 'error'] as const;

/** A level of the log. */
export type Level = (typeof levels)[number];

/** What a project adds to a message: an `error`, and the fields of `LogFields`. */
type Added<T> = { readonly [Name in keyof T]: Name extends 'error' ? unknown : LogFields[string] };

type Write = <T extends object>(message: string, added?: T & Added<T>) => void;

/**
 * Writes the log: `app.logger.warn('the payment provider is slow', { provider: 'payments_api', waited_ms: 1800 })`. The
 * message is a fixed sentence. What changes goes in the fields, a text, a number, a boolean or `null` each, and an
 * error in `error`: its text is never written. A line of a request holds its id and its route.
 */
export interface Logger {
  readonly debug: Write;
  readonly info: Write;
  readonly warn: Write;
  readonly error: Write;
}

/** What an API says of its log. */
export interface LogSettings {
  readonly name: string;
  readonly environment: string;
  readonly version: string;
  /** The lowest level that is written. */
  readonly logLevel: Level;
  /** The level of the line that each request writes. */
  readonly accessLevel: Level;
  /** Whether the standard error shows each event to a developer, with the text of the errors, in place of its line. */
  readonly debug: boolean;
  /** Receives each line, whole and ended by a line feed: the standard error, when there is none. */
  readonly writeLog?: ((line: string) => unknown) | undefined;
}

/** What the core adds to a message, besides its level. */
interface Details {
  readonly error?: unknown;
  /** Where the error comes from. A line of another level has none. */
  readonly origin?: Origin;
  /** The status of the answer, once it is known. */
  readonly status?: number;
  readonly fields?: LogFields;
  readonly shown?: string;
}

function print(text: string): void {
  process.stderr.write(text);
}

/** The log of an API. Its lines have the format that every Orbel version shares. */
export class Log implements Logger {
  readonly #settings: LogSettings;
  readonly #service: Service;
  readonly #lowest: number;
  readonly #requests = new AsyncLocalStorage<TrackedRequest>();

  /** The places of the errors start from `root`, the folder of the project. */
  constructor(settings: LogSettings, root = process.cwd()) {
    const { name, environment, version, logLevel } = settings;

    this.#settings = settings;
    this.#service = { name, environment, version, root };
    this.#lowest = levels.indexOf(logLevel);
  }

  readonly debug: Write = (message, added) => {
    this.#writeAdded('debug', message, added);
  };

  readonly info: Write = (message, added) => {
    this.#writeAdded('info', message, added);
  };

  readonly warn: Write = (message, added) => {
    this.#writeAdded('warning', message, added);
  };

  // The project says what failed, and not where it comes from.
  readonly error: Write = (message, added) => {
    this.#writeAdded('error', message, added);
  };

  /** Runs a work whose lines, those of the project included, say which request it answers. */
  during<T>(request: TrackedRequest, work: () => T): T {
    return this.#requests.run(request, work);
  }

  /** Writes the line that each request has, once it is answered. */
  served(status: number): void {
    this.write(this.#settings.accessLevel, 'request served', { status });
  }

  /** Where an error that the core caught comes from. */
  originOf(caught: Caught): Origin {
    return originOf(caught, this.#service.root);
  }

  /** Writes a line of the core. */
  write(level: Level, message: string, details: Details = {}): void {
    if (levels.indexOf(level) >= this.#lowest) {
      this.#send(this.#eventOf(level, message, details));
    }
  }

  #eventOf(level: Level, message: string, { status, origin = 'unknown', ...details }: Details): LogEvent {
    const request = this.#requests.getStore()?.logged(status);
    const event = { time: new Date(), message, ...(request && { request }), ...details };

    return level === 'error' ? { ...event, level, origin } : { ...event, level };
  }

  #writeAdded(level: Level, message: string, added: object = {}): void {
    const { error, ...fields } = added as LogFields & { readonly error?: unknown };

    this.write(level, message, { error, fields });
  }

  // What collects the lines may fail: the line is then where it is by default, and the request goes on.
  #send(event: LogEvent): void {
    const { debug, writeLog = print } = this.#settings;

    if (debug && writeLog === print) {
      print(displayOf(event, this.#service.root));

      return;
    }

    const line = logLine(this.#service, event);

    try {
      writeLog(line);
    } catch {
      print(line);
    }
  }
}
