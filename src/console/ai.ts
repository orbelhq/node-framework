import { cpSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { Call, Command, Output } from './command.ts';

const source = '.ai/skills';

// Where the AI agents read the skills of a project.
const targets = ['.claude/skills', '.agents/skills'];

/** The files of a folder, by the path of their copy in a target. */
function copiesIn(folder: string, target: string): readonly string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(({ parentPath, name }) => `${target}${join(parentPath, name).slice(folder.length)}`)
    .sort();
}

function installSkills({ root }: Call): Output {
  const folder = join(root, source);

  if (!existsSync(folder)) {
    throw new Error(`There is no ${source} here: run the command at the root of the project.`);
  }

  targets.forEach((target) => {
    cpSync(folder, join(root, target), { recursive: true });
  });

  const files = targets.flatMap((target) => copiesIn(folder, target));

  return { value: { files }, text: `Installed ${String(files.length)} skill files in ${targets.join(' and ')}.` };
}

/** The command that gives the skills of the project to the AI agents. */
export const aiCommands: readonly Command[] = [
  {
    name: 'ai install',
    description: 'Copy the skills of .ai/skills where the AI agents read them',
    run: installSkills,
  },
];
