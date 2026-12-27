import { afterEach, expect, spyOn, test } from 'bun:test';

import { App } from '../../src/http/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { orbel, runLine } from '../../src/console/console.ts';

const given = process.argv;

afterEach(() => {
  process.argv = given;
});

const build = (): App => new App(testConfig());

async function run(...words: readonly string[]): Promise<readonly [code: number, said: string]> {
  const said: string[] = [];
  const say = (text: string): unknown => said.push(text);
  const code = await runLine({ root: '.', source: import.meta.dirname, input: process.stdin, build }, words, {
    print: say,
    printError: say,
  });

  return [code, said.join('\n')];
}

test('without a word, the commands are listed by name', async () => {
  const [code, said] = await run();
  const names = said.split('\n').flatMap((line) => /^ {2}(\S+( \S+)?) {2}/.exec(line)?.[1] ?? []);

  expect(code).toBe(0);
  expect(said).toStartWith('Orbel 1.');
  expect(names).toEqual([...names].sort());
  expect(names).toContain('make resource');
  expect(await run('list')).toEqual([code, said]);
});

test('an option may come before or after the words, and --json gives one value', async () => {
  const [code, said] = await run('about', '--json');

  expect([code, JSON.parse(said)]).toEqual([0, expect.objectContaining({ routes: 0 })]);
  expect(await run('version', 'deprecate', '--sunset=never', '1')).toEqual(
    await run('version', 'deprecate', '1', '--sunset', 'never'),
  );
});

test.each([
  [['coffee'], 'Unknown command "coffee"'],
  [['make'], 'Unknown command "make"'],
  [['about', '--sunset=2027-07-01'], "'--sunset'"],
])('%j ends with the code 2', async (words, message) => {
  const [code, said] = await run(...words);

  expect(code).toBe(2);
  expect(said).toContain(message);
});

test('a command that fails ends with the code 1, and says why to a program too', async () => {
  const [code, said] = await run('make', 'resource', 'product', '--json');

  expect(code).toBe(1);
  expect(said).toStartWith('{"error":"');
  expect(said).toContain('is no name of a model');
});

async function runProcessWith(word: string): Promise<number> {
  process.argv = ['node', 'orbel.ts', word];

  return orbel(build, import.meta.dirname);
}

test('the command of a project reads the arguments of the process', async () => {
  const output = spyOn(process.stdout, 'write').mockReturnValue(true);
  const errors = spyOn(process.stderr, 'write').mockReturnValue(true);

  expect([await runProcessWith('about'), await runProcessWith('coffee')]).toEqual([0, 2]);
  expect(output).toHaveBeenCalledWith(expect.stringContaining('environment'));
  expect(errors).toHaveBeenCalledWith(expect.stringContaining('coffee'));
  output.mockRestore();
  errors.mockRestore();
});
