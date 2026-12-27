import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { aiCommands } from '../../src/console/ai.ts';

const build = (): never => {
  throw new Error('not built');
};

function install(root: string): unknown {
  return aiCommands[0]?.run({
    root,
    build,
    source: import.meta.dirname,
    input: process.stdin,
    options: {},
    words: [],
    print: () => undefined,
  });
}

test('the skills are copied for each agent, over the older ones', () => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));
  const skill = join(root, '.ai/skills/orbel-data');

  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), 'old');
  install(root);
  writeFileSync(join(skill, 'SKILL.md'), 'new');

  expect(install(root)).toEqual({
    value: { files: ['.claude/skills/orbel-data/SKILL.md', '.agents/skills/orbel-data/SKILL.md'] },
    text: 'Installed 2 skill files in .claude/skills and .agents/skills.',
  });
  expect(readFileSync(join(root, '.agents/skills/orbel-data/SKILL.md'), 'utf8')).toBe('new');
});

test('a folder without skills is refused', () => {
  const call = (): unknown => install(mkdtempSync(join(tmpdir(), 'orbel-')));

  expect(call).toThrow('There is no .ai/skills here');
});
