import type { Database } from '../database/index.ts';
import { Fake } from './fake.ts';
import { Storage } from './storage.ts';

/** Adds the fake rows of a module, for `orbel db seed`. */
export type Seed = (seeder: Seeder) => Promise<void>;

/** What a seed fills the tables with. */
export class Seeder {
  /** The database of the API, for the services that create the rows: `new UserService(seeder.database)`. */
  readonly database: Database;
  /** The tables of the models. */
  readonly storage: Storage;
  readonly #fake = new Fake();
  readonly #counts = new Map<string, number>();

  constructor(database: Database) {
    this.database = database;
    this.storage = new Storage(database);
  }

  /** Runs the seeds in order, and gives how many rows each table received. When a row is refused, none is stored. */
  static run(database: Database, seeds: readonly Seed[]): Promise<Readonly<Record<string, number>>> {
    return database.transaction(async () => {
      const seeder = new Seeder(database);

      for (const fill of seeds) {
        await fill(seeder);
      }

      return seeder.counts;
    });
  }

  /**
   * Creates some rows under a name, one after the other, each from the fake values and its number, from 1:
   * `seeder.add('users', 20, (fake) => users.create({ name: fake.name() }))`.
   */
  async add(name: string, count: number, create: (fake: Fake, number: number) => Promise<unknown>): Promise<void> {
    for (let number = 1; number <= count; number += 1) {
      await create(this.#fake, number);
      this.#counts.set(name, (this.#counts.get(name) ?? 0) + 1);
    }
  }

  /** How many rows were created under each name. */
  get counts(): Readonly<Record<string, number>> {
    return Object.fromEntries(this.#counts);
  }
}
