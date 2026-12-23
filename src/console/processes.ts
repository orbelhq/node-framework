import { spawnSync, type StdioOptions } from 'node:child_process';

import { run } from '../foundation/index.ts';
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

const steps = ['format', 'types', 'lint', 'guard', 'test', 'audit'];

interface Checked {
  readonly name: string;
  readonly passed: boolean;
  readonly exit_code: number;
  readonly output: string;
}

function checkStep({ root, print }: Call, name: string): Checked {
  const { code, output } = runProcess(root, ['bun', 'run', name], 'pipe');

  print(code === 0 ? `✓ ${name}` : `✗ ${name}\n${output.trimEnd()}`);

  return { name, passed: code === 0, exit_code: code, output };
}

// Every step runs, even after a failure: one call shows all there is to fix.
function check(call: Call): Output {
  const checked = steps.map((name) => checkStep(call, name));
  const passed = checked.every((step) => step.passed);

  return { value: { passed, steps: checked }, text: '', code: passed ? 0 : 1 };
}

function compose(...words: readonly string[]): Command['run'] {
  return ({ root }) => {
    const { code, output } = runProcess(root, ['docker', 'compose', ...words], 'inherit');

    return { value: { output }, text: output, code };
  };
}

async function serve({ build }: Call): Promise<Output> {
  await run(build());

  return { value: { stopped: true }, text: '' };
}

/** The commands that run the project, its checks and its containers. */
export const processCommands: readonly Command[] = [
  {
    name: 'check',
    description: 'Run every check of the project; the work is done when this passes',
    tool: true,
    run: check,
  },
  { name: 'serve', description: 'Serve the API on http://127.0.0.1:8000 (HOST, PORT)', run: serve },
  {
    name: 'up',
    description: 'Build and start the API with Docker, in the background',
    run: compose('up', '--build', '--detach', '--wait'),
  },
  { name: 'down', description: 'Stop and remove the containers of the project', run: compose('down') },
  { name: 'logs', description: 'Follow the logs of the containers', run: compose('logs', '--follow') },
];
