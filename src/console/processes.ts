import { spawnSync, type StdioOptions } from 'node:child_process';

import { run, work } from '../foundation/index.ts';
import type { Call, Command, Output } from './command.ts';

/** How a process ended. One that could not start says why, with the code 1. */
export interface Ended {
  readonly code: number;
  readonly output: string;
}

/** Runs a program in the folder, and waits for its end. */
export function runProcess(root: string, words: readonly [string, ...string[]], stdio: StdioOptions): Ended {
  const [program, ...rest] = words;
  const { status, stdout, stderr, error } = spawnSync(program, rest, { cwd: root, stdio, encoding: 'utf8' });
  const said = [stdout, stderr, error?.message].filter(Boolean).join('');

  return { code: status ?? 1, output: said };
}

function compose(...words: readonly string[]): Command['run'] {
  return ({ root }) => {
    const { code, output } = runProcess(root, ['docker', 'compose', ...words], 'inherit');

    return { value: { output }, text: output, code };
  };
}

async function serve({ build, source }: Call): Promise<Output> {
  await run(build(), source);

  return { value: { stopped: true }, text: '' };
}

async function runJobs({ build, source }: Call): Promise<Output> {
  await work(build(), source);

  return { value: { stopped: true }, text: '' };
}

/** The commands that run the project and its containers. */
export const processCommands: readonly Command[] = [
  { name: 'serve', description: 'Serve the API on http://127.0.0.1:8000 (HOST, PORT)', run: serve },
  { name: 'jobs work', description: 'Run the background jobs, one at a time, until a signal', run: runJobs },
  {
    name: 'up',
    description: 'Build and start the API with Docker, in the background',
    run: compose('up', '--build', '--detach', '--wait'),
  },
  { name: 'down', description: 'Stop and remove the containers of the project', run: compose('down') },
  { name: 'logs', description: 'Follow the logs of the containers', run: compose('logs', '--follow') },
];
