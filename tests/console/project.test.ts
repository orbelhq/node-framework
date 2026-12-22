import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runInProject } from '../../src/console/project.ts';

const entry = `import { writeFileSync } from 'node:fs';

writeFileSync('words.json', JSON.stringify(process.argv.slice(2)));
process.exitCode = 3;
`;

test('the command of the project gets the words, and gives its exit code', () => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/orbel.ts'), entry);

  expect(runInProject(root, ['routes', '--json']).code).toBe(3);
  expect(readFileSync(join(root, 'words.json'), 'utf8')).toBe('["routes","--json"]');
});

test('a folder that is no project is refused', () => {
  const { code, output } = runInProject(tmpdir(), []);

  expect(code).toBe(1);
  expect(output).toContain('no src/orbel.ts here');
});
