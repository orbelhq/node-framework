import { join } from 'node:path';

import type { Seed } from '../data/index.ts';
import { NumberedFiles } from '../filesystem/index.ts';
import { exportsOf } from './files.ts';

/** Where a project keeps its seeds, one `.ts` file each. */
export const seedsFolder = 'database/seeds';

const seedFiles = new NumberedFiles({ extension: '.ts', one: 'a seed', example: 'users' });

function isSeed(exported: unknown): exported is Seed {
  return typeof exported === 'function';
}

async function readSeed(path: string): Promise<Seed> {
  const { default: seed } = await exportsOf(path);

  if (!isSeed(seed)) {
    throw new TypeError(
      `${path} must export its seed: export default async function seedUsers(seeder: Seeder): Promise<void> { ... }`,
    );
  }

  return seed;
}

/** The seeds of a folder, in the order of the names of their files. */
export function readSeeds(folder: string): Promise<readonly Seed[]> {
  return Promise.all(seedFiles.namesIn(folder).map((name) => readSeed(join(folder, name))));
}

/** The file of the next seed of a folder: `0002_orders.ts` for `orders`. */
export function nextSeed(folder: string, name: string): string {
  return seedFiles.next(folder, name);
}
