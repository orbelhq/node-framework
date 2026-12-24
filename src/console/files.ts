import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { installed } from './packages.ts';
import { runProcess } from './processes.ts';

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

/**
 * Writes the files, by path from the root, then formats them with the Prettier of the project: the length of a name
 * moves the ends of the lines.
 */
export function writeSources(root: string, files: ReadonlyMap<string, string>): void {
  files.forEach((content, path) => {
    write(root, path, content);
  });

  const prettier = installed(root, 'prettier/bin/prettier.cjs');
  const { code } = runProcess(
    root,
    [process.execPath, prettier, '--write', '--ignore-unknown', ...files.keys()],
    'pipe',
  );

  if (code !== 0) {
    throw new Error('The files are written, but Prettier did not format them. Run: npx prettier --write .');
  }
}
