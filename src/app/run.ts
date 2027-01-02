import { isError } from "../observability/exception-fields.ts";
import { Output } from "../observability/output.ts";
import { logProcessEvents } from "../observability/process-events.ts";
import type { Connect } from "./kernel.ts";
import { Program } from "./program.ts";

const REFUSED = 1;
const UNKNOWN_WORD = 2;

/** Starts the project with the word of its command, such as `serve`. */
export async function run(connect: Connect): Promise<never> {
  const [word = ""] = process.argv.slice(2);

  if (word !== "serve") {
    return refuse(
      `The program does not know "${word}". It accepts: serve.`,
      UNKNOWN_WORD,
    );
  }

  try {
    await serve(connect);
  } catch (error) {
    return refuse(isError(error) ? error.message : String(error), REFUSED);
  }

  // A pipe that nobody reads would hold the program.
  process.exit();
}

async function serve(connect: Connect): Promise<void> {
  const program = new Program(process.env, new Output(process.stdout));
  logProcessEvents(program.logger);
  const asked = stopAsked();

  try {
    await program.start(connect);
  } catch (error) {
    program.logger.exception(error);
    await program.logger.close();
    throw error;
  }

  await asked;
  await program.stop();
}

/** Who hosts the program can ask twice: the second time changes nothing. */
function stopAsked(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  process.on("SIGTERM", () => resolve());
  process.on("SIGINT", () => resolve());

  return promise;
}

function refuse(sentence: string, code: number): never {
  process.stderr.write(`${sentence}\n`);
  process.exit(code);
}
