import { describeFailure, factsOf } from './failure.ts';
import { type LogFields, writableFields } from './fields.ts';
import { isSensitive, longestText } from './sensitive.ts';

/** Where to look first: in Orbel, in the project, or anywhere. */
export type Origin = 'orbel' | 'product' | 'unknown';

/** What each line says of the API that writes it. */
export interface Service {
  readonly name: string;
  readonly environment: string;
  readonly version: string;
  /** The folder of the project, that the places of an error start from. */
  readonly root: string;
}

/** The request that a line is about: its id is checked, and its route is the template that the router found. */
export interface LoggedRequest {
  readonly id: string;
  readonly trace: string | null;
  readonly method: string;
  readonly route: string;
  readonly answer?: { readonly status: number; readonly milliseconds: number };
}

/** What happened. An error always has an origin, and nothing else has one. */
export type LogEvent = {
  readonly time: Date;
  readonly message: string;
  readonly request?: LoggedRequest;
  readonly error?: unknown;
  readonly fields?: LogFields;
  /** What the display of a developer adds to the message, as the log may not hold it. */
  readonly shown?: string;
} & ({ readonly level: 'error'; readonly origin: Origin } | { readonly level: 'debug' | 'info' | 'warning' });

function safeMessage(message: string): string {
  const sentence = message.slice(0, longestText).replace(/\p{Cc}/gu, ' ');

  return isSensitive(sentence) ? 'message left out: it held a value' : sentence || 'no message';
}

const outOfRequest = { request_id: null, trace_id: null, method: null, route: null };
const unanswered = { status: null, milliseconds: null };

function requestFields(request?: LoggedRequest): Readonly<Record<string, string | number | null>> {
  if (request === undefined) {
    return { ...outOfRequest, ...unanswered };
  }

  const { id, trace, method, route, answer: { status, milliseconds } = unanswered } = request;

  return { request_id: id, trace_id: trace, method, route, status, milliseconds };
}

/** One line of the log, in the format that every Orbel version shares. */
export function logLine({ name, environment, version, root }: Service, event: LogEvent): string {
  const { time, level, message, request, error, fields } = event;
  const line = {
    time: time.toISOString(),
    level,
    message: safeMessage(message),
    service: name,
    environment,
    version,
    ...requestFields(request),
    origin: event.level === 'error' ? event.origin : null,
    error: error === undefined ? null : describeFailure(error, root),
    fields: writableFields({ ...factsOf(error), ...fields }),
  };

  return `${JSON.stringify(line)}\n`;
}
