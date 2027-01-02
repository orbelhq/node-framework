import nodeConsole, { Console } from "node:console";
import { PassThrough } from "node:stream";
import { format } from "node:util";
import { exceptionFields, isError } from "./exception-fields.ts";
import { HIDDEN } from "./json-line.ts";
import type { Level } from "./level.ts";
import type { Logger } from "./logger.ts";

type Print = (...values: readonly unknown[]) => void;

/** What an installed package prints becomes a line of the logs (O1). */
export function libraryConsole(logger: Logger): Console {
  const debug = printer(logger, "debug");
  const info = printer(logger, "info");
  const warn = printer(logger, "warn");
  const error = printer(logger, "error");
  const first = (value: unknown): void => info(value);

  // Each other method, such as `count`, calls one of these.
  const ours = Object.assign(
    new Console(new PassThrough()),
    { debug, trace: debug, log: info, info, warn, error },
    { dir: first, dirxml: info, table: first },
  );

  return Object.assign(ours, methodsOnlyIn(nodeConsole, ours));
}

/** `profile`, for example, which only an inspector reads. */
function methodsOnlyIn(other: Console, ours: Console): object {
  const entries = Object.entries(other);

  return Object.fromEntries(entries.filter(([name]) => !(name in ours)));
}

function printer(logger: Logger, level: Level): Print {
  return (...values) => {
    if (!logger.writes(level)) {
      return;
    }

    const failure = values.find(isError);

    logger.write({
      level,
      event: "library.message",
      message: format(...values.map(withoutContent)),
      fields: failure === undefined ? {} : exceptionFields(failure),
    });
  };
}

/** An object could hold a secret. */
function withoutContent(value: unknown): unknown {
  if (isError(value)) {
    return exceptionFields(value)["exception.type"];
  }

  const isPlain =
    value === null || !["object", "function"].includes(typeof value);

  return isPlain ? value : HIDDEN;
}
