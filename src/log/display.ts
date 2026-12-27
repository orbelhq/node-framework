import { inspect } from 'node:util';

import { chainOf, factsOf, typeOf } from './failure.ts';
import { leftOut, writableFields } from './fields.ts';
import type { LogEvent, LoggedRequest } from './line.ts';
import { placesOf } from './places.ts';
import { isSensitive } from './sensitive.ts';

// What a client sent may be in the text: nothing of it reaches the terminal as an order.
function printable(text: string): string {
  return text.replace(/(?!\n)\p{Cc}/gu, ' ');
}

function indent(text: string, spaces: number): string {
  return printable(text).replace(/^/gm, ' '.repeat(spaces));
}

function timeOf(time: Date): string {
  return [time.getHours(), time.getMinutes(), time.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');
}

function requestOf({ method, route, answer }: LoggedRequest): string {
  const told = answer === undefined ? '' : ` ${String(answer.status)} ${String(answer.milliseconds)} ms`;

  return `  ${method} ${route}${told}`;
}

function errorOf(error: unknown, root: string): readonly string[] {
  if (!(error instanceof Error)) {
    return [indent(inspect(error), 2)];
  }

  const places = placesOf(error, root).map((place) => indent(place, 4));

  return [indent(`${typeOf(error)}: ${error.message}`, 2), ...places];
}

// Why the line of the log, elsewhere, holds less than what the code gave.
function omissionsOf({ message, fields = {} }: LogEvent): readonly string[] {
  const reasons = leftOut(fields).map(({ name, reason }) => `${name}, ${reason}`);
  const told = isSensitive(message) ? ['the message, which looks like it holds a value', ...reasons] : reasons;

  return told.map((omission) => indent(`left out of the log: ${omission}`, 2));
}

/**
 * An event as a developer reads it, on their own computer: the text of the error too, which a line of the log never
 * holds, and what such a line leaves out.
 */
export function displayOf(event: LogEvent, root: string): string {
  const { time, level, message, request, error, shown } = event;
  const fields = Object.entries(writableFields({ ...factsOf(error), ...event.fields }) ?? {});
  const heading = `${timeOf(time)} ${level.toUpperCase()} ${message}${request === undefined ? '' : requestOf(request)}`;
  const lines = [
    shown === undefined ? heading : `${heading}  ${shown}`,
    ...(error === undefined ? [] : chainOf(error).flatMap((one) => errorOf(one, root))),
    ...fields.map(([name, value]) => indent(`${name}: ${String(value)}`, 2)),
    ...omissionsOf(event),
  ];

  return `${printable(lines.join('\n'))}\n`;
}
