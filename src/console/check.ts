import { type Call, type Command, type Output, UsageError } from './command.ts';
import { guard } from './guard.ts';
import { auditor, installed } from './packages.ts';
import { type Ended, runProcess } from './processes.ts';

/** A step of `orbel check`, run at the root of the project. */
type Step = (root: string) => Ended;

// The program of a package of the project, whatever the PATH says.
function tool(file: string, ...words: readonly string[]): Step {
  return (root) => runProcess(root, [process.execPath, installed(root, file), ...words], 'pipe');
}

const testWords = [
  '--env-file=.env.test',
  '--test',
  '--test-timeout=60000',
  '--experimental-test-coverage',
  '--test-coverage-include={src,bootstrap,database}/**/*.ts',
  '--test-coverage-lines=100',
  '--test-coverage-functions=100',
  'tests/**/*.test.ts',
];

// On Windows, a package manager is a batch file, which only the shell starts.
function audit(root: string): Ended {
  const program = auditor(root);

  return runProcess(
    root,
    process.platform === 'win32' ? ['cmd', '/d', '/c', program, 'audit'] : [program, 'audit'],
    'pipe',
  );
}

// The framework holds the steps, so that a project cannot loosen them.
const steps: ReadonlyMap<string, Step> = new Map([
  ['format', tool('prettier/bin/prettier.cjs', '--check', '.')],
  ['types', tool('typescript/bin/tsc', '--noEmit')],
  ['lint', tool('eslint/bin/eslint.js', '--flag', 'unstable_native_nodejs_ts_config', '--max-warnings', '0', '.')],
  ['guard', guard],
  ['test', (root) => runProcess(root, [process.execPath, ...testWords], 'pipe')],
  ['audit', audit],
]);

interface Checked {
  readonly name: string;
  readonly passed: boolean;
  readonly output: string;
}

function runStep({ root, print }: Call, name: string, step: Step): Checked {
  const { code, output } = step(root);

  print(code === 0 ? `✓ ${name}` : `✗ ${name}\n${output.trimEnd()}`);

  return { name, passed: code === 0, output };
}

/** The steps that the words name, in the order of the check; all of them without a word. */
function chosen(words: readonly string[]): readonly (readonly [string, Step])[] {
  const unknown = words.find((word) => !steps.has(word));

  if (unknown !== undefined) {
    throw new UsageError(`Unknown step ${JSON.stringify(unknown)}: the steps are ${[...steps.keys()].join(', ')}.`);
  }

  return [...steps].filter(([name]) => words.length === 0 || words.includes(name));
}

// Every step runs, even after a failure: one call shows all there is to fix.
function check(call: Call): Output {
  const checked = chosen(call.words).map(([name, step]) => runStep(call, name, step));
  const passed = checked.every((step) => step.passed);

  return { value: { passed, steps: checked }, text: '', code: passed ? 0 : 1 };
}

/** The command that verifies the project. */
export const checkCommands: readonly Command[] = [
  {
    name: 'check',
    description: 'Run every check of the project, or the steps named; the work is done when it passes',
    tool: true,
    run: check,
  },
];
