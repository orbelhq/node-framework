import type { Readable } from 'node:stream';

import { type App, serveDomains } from '../http/index.ts';

/** What a command gives back: one JSON value with `--json`, and its text otherwise. */
export interface Output {
  readonly value: unknown;
  readonly text: string;
  /** The exit code, 0 by default: a check that failed has a result too. */
  readonly code?: number;
}

/** The project that a command runs in. */
export interface Project {
  readonly root: string;
  /** The folder of its domains: `src`, or the one of its JavaScript. */
  readonly source: string;
  /** Builds what `bootstrap/` says of the API, without its domains, with the settings of the environment. */
  readonly build: () => App;
  /** What the command reads: the standard input of the process. */
  readonly input: Readable;
}

/** One call of a command. */
export interface Call extends Project {
  /** What follows the name of the command, without its options. */
  readonly words: readonly string[];
  /** The options that have a value: `--sunset=2027-07-01`. */
  readonly options: Readonly<Record<string, string | undefined>>;
  /** Shows a line while the command runs. Silent with `--json`. */
  readonly print: (line: string) => void;
}

/** A command of `orbel`. */
export interface Command {
  /** Its words: `make resource`. */
  readonly name: string;
  readonly description: string;
  /** The names of its options besides `--json`. */
  readonly options?: readonly string[];
  /** Whether `orbel mcp` gives it to an AI agent. */
  readonly tool?: true;
  readonly run: (call: Call) => Output | Promise<Output>;
}

async function ask(read: (app: App, call: Call) => Output | Promise<Output>, call: Call): Promise<Output> {
  const app = call.build();

  try {
    await serveDomains(app, call.source);

    return await read(app, call);
  } finally {
    await app.close();
  }
}

/** Runs a command on the API, and closes it after. */
export function onApi(read: (app: App, call: Call) => Output | Promise<Output>): Command['run'] {
  return ask.bind(undefined, read);
}

/** A command line that says too little, or something else than the command reads: the exit code is 2. */
export class UsageError extends Error {}

/** The files that a command wrote, and what to do next. */
export interface Change {
  readonly created: readonly string[];
  readonly updated: readonly string[];
  readonly next: string;
}

/** What follows a command that writes the migration of a table. */
export const migrateNext = 'Create its table: npx orbel migrate';

/** The output of a command that changes the code of the project. */
export function changed({ created, updated, next }: Change): Output & { readonly value: object } {
  const lines = [...created.map((file) => `Created: ${file}`), ...updated.map((file) => `Updated: ${file}`), next];

  return { value: { files: [...created, ...updated], next }, text: lines.filter(Boolean).join('\n') };
}

type Row = readonly string[];

function widthOf(rows: readonly Row[], column: number): number {
  return Math.max(...rows.map((row) => String(row[column]).length));
}

function align(row: Row, widths: readonly number[]): string {
  return row
    .map((cell, column) => cell.padEnd(Number(widths[column])))
    .join('  ')
    .trimEnd();
}

/** Rows in aligned columns. The first row has every column. */
export function table(rows: readonly [Row, ...Row[]]): string {
  const widths = rows[0].map((_cell, column) => widthOf(rows, column));

  return rows.map((row) => align(row, widths)).join('\n');
}
