import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { runLine, terminalOfProcess } from './console.ts';
import { type Ended, runProcess } from './processes.ts';

const entry = 'src/orbel.ts';

/** The API of a command that only reads the files of the project: there is none. */
export function withoutApi(): never {
  throw new Error('This command does not load the API.');
}

// The project takes the place of this process: a signal then reaches the server or the worker itself. As a child, it
// would go on without its parent. Windows has neither these signals nor `execve`.
function runEntry(root: string, words: readonly string[]): Ended {
  const command = ['--env-file-if-exists=.env', entry, ...words];

  if (process.platform !== 'win32') {
    process.chdir(root);
    process.execve?.(process.execPath, [process.execPath, ...command]);
  }

  return runProcess(root, [process.execPath, ...command], 'inherit');
}

/**
 * Runs a command in the project of the folder, with the version of the framework that the project uses. The command
 * `check` runs here: code that does not load is what it reports, and the settings of `.env` never reach the tests.
 */
export async function runInProject(root: string, words: readonly string[]): Promise<Ended> {
  if (!existsSync(join(root, entry))) {
    return { code: 1, output: `There is no ${entry} here: run the command at the root of the project.\n` };
  }

  if (words[0] === 'check') {
    const project = { root, source: join(root, 'src'), input: process.stdin, build: withoutApi };

    return { code: await runLine(project, words, terminalOfProcess), output: '' };
  }

  return runEntry(root, words);
}
