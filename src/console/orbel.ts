#!/usr/bin/env node
import { command } from './command.ts';

/** The exit code of the command that the process was started with. */
export const code = command(process.argv.slice(2), {
  root: process.cwd(),
  print: (text) => {
    process.stdout.write(`${text}\n`);
  },
});

process.exitCode = code;
