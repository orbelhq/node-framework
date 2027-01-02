import { cutText, jsonSize, MAX_VALUE_BYTES, TRUNCATED } from "./json-line.ts";
import { withoutRefusedValue } from "./refused-value.ts";

const MAX_CAUSES = 7;
const MAX_ERRORS_READ = 1_000;
const BETWEEN_MESSAGES = " < ";

/** A line of a message can look like a call, but it rarely has a place. */
const CALL = /^ {4}at (.*(?::\d+:\d+|<anonymous>|native|\(index \d+)\)?)$/;

type ExceptionFields = Readonly<Record<string, string | boolean>>;

/** An error can hold anything, so it is read once, and checked. */
interface Failure {
  readonly type: string;
  readonly message: string;
  readonly calls: readonly string[];
}

/** The error with all its causes. It never throws, whatever was thrown. */
export function exceptionFields(thrown: unknown): ExceptionFields {
  try {
    return isError(thrown)
      ? fieldsOf(failuresOf(thrown))
      : fixedFields(
          typeof thrown,
          "Something that is not an error was thrown.",
        );
  } catch {
    return fixedFields("unknown", "An error that cannot be read was thrown.");
  }
}

/** `Error.isError` refuses an older class, written without `class`. */
export function isError(value: unknown): value is Error {
  try {
    return Error.isError(value) || value instanceof Error;
  } catch {
    return false;
  }
}

function fixedFields(type: string, message: string): ExceptionFields {
  return { "exception.type": type, "exception.message": message };
}

function fieldsOf([error, ...causes]: readonly [
  Failure,
  ...(readonly Failure[]),
]): ExceptionFields {
  const shown = causes.slice(-MAX_CAUSES);
  const messages = [
    error.message,
    ...shown.map(({ type, message }) => `${type}: ${message}`),
  ];
  const message = joinedWithinLimit(messages);
  const places = shown.map(({ type, calls }) =>
    [type, ...calls.slice(0, 1)].join(" "),
  );
  const isWhole = message === messages.join(BETWEEN_MESSAGES);

  return {
    "exception.type": error.type,
    "exception.message": message,
    "exception.stacktrace": [...places, ...error.calls].join("\n"),
    [TRUNCATED]: !isWhole || causes.length > shown.length,
  };
}

/** An error can be its own cause, so each one is read once. */
function failuresOf(error: Error): readonly [Failure, ...Failure[]] {
  const seen = new Set<Error>([error]);
  const causes: Failure[] = [];
  const waiting = causesOf(error);

  while (waiting.length > 0 && seen.size < MAX_ERRORS_READ) {
    const next = waiting.pop();

    if (next !== undefined && !seen.has(next)) {
      seen.add(next);
      causes.push(failureOf(next));
      waiting.push(...causesOf(next));
    }
  }

  return [failureOf(error), ...causes];
}

/** The last one is the first to read: its cause, then what failed together. */
function causesOf(error: Error): Error[] {
  const together: unknown = Reflect.get(error, "errors");
  const several: readonly unknown[] = Array.isArray(together) ? together : [];

  return [error.cause, ...several.slice(0, MAX_ERRORS_READ)]
    .filter(isError)
    .toReversed();
}

function failureOf(error: Error): Failure {
  const message = textOf(error, "message");

  return {
    type: typeOf(error),
    message: withoutRefusedValue(message),
    calls: callsOf(textOf(error, "stack"), message),
  };
}

function typeOf(error: Error): string {
  const type: unknown = Reflect.get(error, "constructor");

  return (typeof type === "function" && textOf(type, "name")) || "Error";
}

function textOf(source: object, name: string): string {
  const value: unknown = Reflect.get(source, name);

  return typeof value === "string" ? value : "";
}

/** The old lines of a message that changed can look like calls. */
function callsOf(stack: string, message: string): readonly string[] {
  const start = stack.indexOf(message);
  const hasChanged = start === -1;
  const lines = stack
    .slice(hasChanged ? 0 : start + message.length)
    .split("\n");
  const calls = lines.map((line) => CALL.exec(line)?.[1]);

  return calls
    .slice(hasChanged ? calls.lastIndexOf(undefined) + 1 : 0)
    .filter((call) => call !== undefined);
}

/** The shortest first: what it does not use goes to the others. */
function joinedWithinLimit(messages: readonly string[]): string {
  const separators = BETWEEN_MESSAGES.length * (messages.length - 1);
  const shortestFirst = messages
    .map((message, position) => ({ message, position }))
    .sort((one, other) => jsonSize(one.message) - jsonSize(other.message));
  const kept = [...messages];
  let room = MAX_VALUE_BYTES - separators;
  let left = messages.length;

  for (const { message, position } of shortestFirst) {
    const part = cutText(message, Math.floor(room / left));
    kept[position] = part;
    room -= jsonSize(part);
    left -= 1;
  }

  return kept.join(BETWEEN_MESSAGES);
}
