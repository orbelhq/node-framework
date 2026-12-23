import { createInterface } from 'node:readline';

import { type Answer, type Fields, jsonResult, McpServer, type Toolbox } from '../mcp/index.ts';
import type { Call, Command, Output } from './command.ts';
import { frameworkVersion } from './inspect.ts';
import type { Terminal } from './writer.ts';

/** Runs a command line, and gives its exit code. */
export type Run = (words: readonly string[], terminal: Terminal) => Promise<number>;

/** The commands of the project that an AI agent may run, each with its JSON result. */
export class CommandTools implements Toolbox<undefined> {
  readonly #commands: readonly Command[];
  readonly #run: Run;

  constructor(commands: readonly Command[], run: Run) {
    this.#commands = commands.filter(({ tool }) => tool);
    this.#run = run;
  }

  list(): Promise<readonly Fields[]> {
    const inputSchema = { type: 'object', properties: {} };

    return Promise.resolve(this.#commands.map(({ name, description }) => ({ name, description, inputSchema })));
  }

  call(name: string): Promise<Fields> | undefined {
    const isKnown = this.#commands.some((command) => command.name === name);

    return isKnown ? this.#result(name) : undefined;
  }

  async #result(name: string): Promise<Fields> {
    const printed: string[] = [];
    const print = (text: string): unknown => printed.push(text);
    const code = await this.#run([name, '--json'], { print, printError: print });

    return jsonResult(printed.join('\n'), code !== 0);
  }
}

const unreadable: Answer = {
  status: 400,
  message: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The message is not JSON.' } },
};

async function answerLine(server: McpServer<undefined>, line: string): Promise<Answer | undefined> {
  let message: unknown;

  try {
    message = JSON.parse(line);
  } catch {
    return unreadable;
  }

  return server.answer(message, undefined);
}

// A notification has no answer.
function printAnswer(print: Call['print'], answer: Answer | undefined): void {
  if (answer !== undefined) {
    print(JSON.stringify(answer.message));
  }
}

/** Answers each line of the input, a message of the protocol, with one line, until the input ends. */
export async function serveTools({ input, print }: Call, tools: CommandTools): Promise<Output> {
  const server = new McpServer({ name: 'orbel', version: frameworkVersion() }, tools);

  for await (const line of createInterface({ input })) {
    printAnswer(print, await answerLine(server, line));
  }

  return { value: { ended: true }, text: '' };
}
