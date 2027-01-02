import nodeConsole from "node:console";
import { libraryConsole } from "./library-console.ts";
import type { Logger } from "./logger.ts";

/** More than a line of log holds. V8 keeps 10, and never says that it lost some. */
const CALLS_OF_AN_ERROR = 100;

/** What nobody else deals with in the program goes to the logs (O1, O4). */
export function logProcessEvents(logger: Logger): void {
  Error.stackTraceLimit = CALLS_OF_AN_ERROR;

  // The same object as the global one, and as the module that a package imports.
  Object.assign(nodeConsole, libraryConsole(logger));

  // Node.js writes each warning itself, as a text that is not a line of JSON.
  process.removeAllListeners("warning");
  process.on("warning", (warning) => nodeConsole.warn(warning.message));

  // The other requests do not depend on a promise that nobody awaits.
  process.on("unhandledRejection", (reason) => logger.exception(reason));
  process.on("uncaughtException", (error) => stopAfter(error, logger));
}

/** What runs could be half broken (M8): who hosts the program starts it again. */
async function stopAfter(error: unknown, logger: Logger): Promise<void> {
  logger.exception(error);
  await logger.close();
  process.exit(1);
}
