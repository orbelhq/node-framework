import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { type Ended, runProcess } from './processes.ts';

const entry = 'src/orbel.ts';

/** Runs a command in the project of the folder, with the version of the framework that the project uses. */
export function runInProject(root: string, words: readonly string[]): Ended {
  if (!existsSync(join(root, entry))) {
    return { code: 1, output: `There is no ${entry} here: run the command at the root of the project.\n` };
  }

  return runProcess(root, [process.execPath, '--env-file-if-exists=.env', entry, ...words], 'inherit');
}
