import type { App } from '../http/index.ts';
import { type Command, onApi, type Output } from './command.ts';

async function seed(app: App): Promise<Output> {
  const seeded = await app.seed();
  const counts = Object.entries(seeded).map(([name, count]) => `${name}: ${String(count)} rows`);

  return {
    value: { seeded },
    text:
      counts.length === 0
        ? 'Nothing to seed: add a seed with app.seeds(...) in bootstrap/routes.ts.'
        : `Seeded ${counts.join(', ')}`,
  };
}

/** The command that fills the tables. */
export const seedCommands: readonly Command[] = [
  { name: 'db seed', description: 'Fill the tables with the seeds of app.seeds(...)', run: onApi(seed) },
];
