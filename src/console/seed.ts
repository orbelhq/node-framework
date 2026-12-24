import { join } from 'node:path';

import { type App, nextSeed, seedsFolder } from '../http/index.ts';
import { type Call, changed, type Command, onApi, type Output } from './command.ts';
import { writeSources } from './files.ts';
import { seedOf } from './resource.ts';

async function seed(app: App, { root }: Call): Promise<Output> {
  const seeded = await app.seed(join(root, seedsFolder));
  const counts = Object.entries(seeded).map(([name, count]) => `${name}: ${String(count)} rows`);

  return {
    value: { seeded },
    text:
      counts.length === 0
        ? 'Nothing to seed: write a file of database/seeds with orbel make seed users.'
        : `Seeded ${counts.join(', ')}`,
  };
}

function makeSeed({ root, words: [name = ''] }: Call): Output {
  const file = `${seedsFolder}/${nextSeed(join(root, seedsFolder), name)}`;

  writeSources(root, new Map([[file, seedOf(name)]]));

  return changed({ created: [file], updated: [], next: 'Write its rows, then run: npx orbel db seed' });
}

/** The commands of the seeds, one `.ts` file each. */
export const seedCommands: readonly Command[] = [
  {
    name: 'db seed',
    description: 'Add the rows of the files of database/seeds, in the order of their names',
    run: onApi(seed),
  },
  {
    name: 'make seed',
    description: 'Create the next file of database/seeds: make seed orders',
    run: makeSeed,
  },
];
