import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/** The nearest folder that holds one of the paths, from the project up to the root of the disk. */
function folderOf(project: string, ...paths: readonly string[]): string | undefined {
  if (paths.some((path) => existsSync(join(project, path)))) {
    return project;
  }

  const parent = dirname(project);

  return parent === project ? undefined : folderOf(parent, ...paths);
}

/**
 * The path of a program that the project installs, from the project. In a workspace, the packages may be at the root of
 * the repository.
 */
export function installed(project: string, file: string): string {
  const path = join('node_modules', file);

  return join(relative(project, folderOf(project, path) ?? project), path);
}

/** The program that audits the packages, the one that wrote the nearest lockfile: npm, unless it is pnpm. */
export function auditor(project: string): 'npm' | 'pnpm' {
  const folder = folderOf(project, 'package-lock.json', 'pnpm-lock.yaml');

  return folder === undefined || existsSync(join(folder, 'package-lock.json')) ? 'npm' : 'pnpm';
}
