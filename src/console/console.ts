import { parseArgs } from 'node:util';

import { type Config, loadConfig } from '../config/index.ts';
import type { App } from '../http/index.ts';
import { aiCommands } from './ai.ts';
import { cacheCommands } from './cache.ts';
import { checkCommands } from './check.ts';
import { type Call, type Command, type Output, type Project, table, UsageError } from './command.ts';
import { frameworkVersion, inspectCommands } from './inspect.ts';
import { jobsCommands } from './jobs.ts';
import { makeCommands } from './make.ts';
import { CommandTools, serveTools } from './mcp.ts';
import { migrateCommands } from './migrate.ts';
import { processCommands } from './processes.ts';
import { seedCommands } from './seed.ts';
import { versionCommands } from './versions.ts';
import { type Terminal, type Writer, writerFor } from './writer.ts';

const list: Command = { name: 'list', description: 'List the commands', run: () => listed() };

const mcp: Command = {
  name: 'mcp',
  description: 'Give the commands check, openapi and routes to an AI agent, by the standard input and output',
  run: (call) => serveTools(call, new CommandTools(commands, (words, terminal) => runLine(call, words, terminal))),
};

const commands: readonly Command[] = [
  list,
  mcp,
  ...inspectCommands,
  ...aiCommands,
  ...cacheCommands,
  ...checkCommands,
  ...processCommands,
  ...jobsCommands,
  ...makeCommands,
  ...migrateCommands,
  ...seedCommands,
  ...versionCommands,
].sort((one, other) => one.name.localeCompare(other.name));

function listed(): Output {
  const version = frameworkVersion();
  const described = commands.map(({ name, description }) => ({ name, description }));
  const rows = described.map(({ name, description }) => [`  ${name}`, description]);

  return { value: { version, commands: described }, text: table([[`Orbel ${version}`, ''], ...rows]) };
}

/** The standard output and the standard error of the process. */
export const terminalOfProcess: Terminal = {
  print: (text) => process.stdout.write(`${text}\n`),
  printError: (text) => process.stderr.write(`${text}\n`),
};

// The names are sorted: of two that start the line, the last one is the longest.
function find(words: readonly string[]): Command {
  const line = `${words.join(' ') || list.name} `;
  const command = commands.findLast(({ name }) => line.startsWith(`${name} `));

  if (command === undefined) {
    throw new UsageError(`Unknown command ${JSON.stringify(line.trim())}: run orbel list.`);
  }

  return command;
}

type Arguments = Pick<Call, 'words' | 'options'>;

function readArguments({ name, options = [] }: Command, words: readonly string[]): Arguments {
  const declared = Object.fromEntries(options.map((option) => [option, { type: 'string' } as const]));
  const args = words.slice(name.split(' ').length).filter((word) => word !== '--json');

  try {
    const { positionals, values } = parseArgs({ args, options: declared, allowPositionals: true });

    return { words: positionals, options: values };
  } catch (error) {
    throw new UsageError(messageOf(error));
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function runCommand(project: Project, words: readonly string[], writer: Writer): Promise<number> {
  const command = find(words);
  const output = await command.run({ ...project, ...readArguments(command, words), print: writer.progress });

  writer.result(output);

  return output.code ?? 0;
}

function codeOf(error: unknown): number {
  return error instanceof UsageError ? 2 : 1;
}

/** Runs the command of a line in the project, and returns its exit code. An error is written, never thrown. */
export async function runLine(project: Project, words: readonly string[], terminal: Terminal): Promise<number> {
  const writer = writerFor(words, terminal);

  try {
    return await runCommand(project, words, writer);
  } catch (error) {
    writer.error(messageOf(error));

    return codeOf(error);
  }
}

/**
 * The command of a project: `process.exitCode = await orbel(api, import.meta.dirname)` in `src/orbel.ts`, whose folder
 * holds the domains. Each command prints its result, as one JSON value with `--json`. The exit code is 0, 1 for a
 * failure and 2 for a command line that says too little.
 */
export function orbel(build: (config: Config) => App, source: string): Promise<number> {
  const project = { root: process.cwd(), source, build: () => build(loadConfig()), input: process.stdin };

  return runLine(project, process.argv.slice(2), terminalOfProcess);
}
