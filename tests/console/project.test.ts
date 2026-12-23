import { expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runInProject, withoutApi } from '../../src/console/project.ts';

const entry = `import { writeFileSync } from 'node:fs';

writeFileSync('words.json', JSON.stringify(process.argv.slice(2)));
process.exitCode = 3;
`;

test('the command of the project gets the words, and gives its exit code', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/orbel.ts'), entry);

  expect((await runInProject(root, ['routes', '--json'])).code).toBe(3);
  expect(readFileSync(join(root, 'words.json'), 'utf8')).toBe('["routes","--json"]');
});

test('a folder that is no project is refused', async () => {
  const { code, output } = await runInProject(tmpdir(), []);

  expect(code).toBe(1);
  expect(output).toContain('no src/orbel.ts here');
});

test('a check does not load the code of the project, which may be broken', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));
  const output = spyOn(process.stdout, 'write').mockReturnValue(true);

  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/orbel.ts'), entry);

  expect((await runInProject(root, ['check', 'guard', '--json'])).code).toBe(1);
  expect(output).toHaveBeenCalledWith(expect.stringContaining('"name":"guard","passed":false'));
  expect(existsSync(join(root, 'words.json'))).toBe(false);
  output.mockRestore();
});

test('a command that reads files alone has no API', () => {
  expect(withoutApi).toThrow('does not load the API');
});
