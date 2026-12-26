import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runInProject, withoutApi } from '../../src/console/project.ts';

const entry = `import { writeFileSync } from 'node:fs';

writeFileSync('words.json', JSON.stringify(process.argv.slice(2)));
process.exitCode = 3;
`;
const waiting = `process.on('SIGTERM', () => process.exit(7));
setInterval(() => undefined, 1000);
console.log(process.pid);
`;
const folder = process.cwd();
const { platform, execve } = Object.getOwnPropertyDescriptors(process);

afterEach(() => {
  mock.restore();
  process.chdir(folder);
  Object.defineProperties(process, { platform, execve: execve ?? {} });
});

function projectWith(code: string): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/orbel.ts'), code);

  return root;
}

test('the project takes the place of the command, so that a signal reaches it', async () => {
  const command = spawn(process.execPath, [join(folder, 'src/console/orbel.ts'), 'serve'], {
    cwd: projectWith(waiting),
  });
  const [said] = (await once(command.stdout, 'data')) as [Buffer];

  command.kill('SIGTERM');
  expect(await once(command, 'exit')).toEqual([7, null]);
  expect(Number(said.toString())).toBe(Number(command.pid));
});

test.each(['win32', 'aix'])('where no process takes the place of another, %s, the project is a child', async (name) => {
  const root = projectWith(entry);

  Object.defineProperties(process, { platform: { value: name }, execve: { value: undefined, configurable: true } });

  expect((await runInProject(root, ['routes', '--json'])).code).toBe(3);
  expect(readFileSync(join(root, 'words.json'), 'utf8')).toBe('["routes","--json"]');
});

test('a folder that is no project is refused', async () => {
  const { code, output } = await runInProject(tmpdir(), []);

  expect(code).toBe(1);
  expect(output).toContain('no src/orbel.ts here');
});

test('a check does not load the code of the project, which may be broken', async () => {
  const root = projectWith(entry);
  const output = spyOn(process.stdout, 'write').mockReturnValue(true);

  expect((await runInProject(root, ['check', 'guard', '--json'])).code).toBe(1);
  expect(output).toHaveBeenCalledWith(expect.stringContaining('"name":"guard","passed":false'));
  expect(existsSync(join(root, 'words.json'))).toBe(false);
});

test('a command that reads files alone has no API', () => {
  expect(withoutApi).toThrow('does not load the API');
});
