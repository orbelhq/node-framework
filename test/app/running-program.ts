import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { type Line, readLine } from "../observability/lines.ts";

const WITNESS = fileURLToPath(import.meta.resolve("../../witness/src/main.ts"));

export const LOCAL = `
ENVIRONMENT=local
DATABASE_URL=sqlite::memory:
`;

interface Ended {
  readonly code: unknown;
  readonly lines: readonly Line[];
  readonly said: string;
}

/** The real program of a project, in its own process. */
export class RunningProgram {
  readonly #process: ChildProcess;
  readonly #logs: Promise<string>;
  readonly #said: Promise<string>;
  readonly #code: Promise<unknown[]>;

  constructor(word: string, settings = "", main = WITNESS) {
    const program = spawn(process.execPath, [main, word], {
      env: { ...process.env, ...parseEnv(settings) },
    });
    this.#process = program;
    this.#logs = text(program.stdout);
    this.#said = text(program.stderr);
    this.#code = once(program, "exit");
  }

  static async serve(port: number): Promise<RunningProgram> {
    const program = new RunningProgram("serve", `${LOCAL}PORT=${port}`);
    const { stdout } = program.#process;
    assert.ok(stdout);
    await once(stdout, "data");

    return program;
  }

  signal(name: NodeJS.Signals): void {
    this.#process.kill(name);
  }

  async end(): Promise<Ended> {
    const [code] = await this.#code;
    const logs = await this.#logs;
    const lines = logs.split("\n").filter((line) => line !== "");

    return { code, lines: lines.map(readLine), said: await this.#said };
  }
}

export async function freePort(): Promise<number> {
  const server = createServer().listen(0);
  await once(server, "listening");
  const port = portOf(server);
  server.close();

  return port;
}

export function portOf(server: Server): number {
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);

  return address.port;
}
