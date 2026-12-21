#!/usr/bin/env node
import { runInProject } from './project.ts';

/** How the command that the process was started with ended. */
export const ended = runInProject(process.cwd(), process.argv.slice(2));

process.stderr.write(ended.output);
process.exitCode = ended.code;
