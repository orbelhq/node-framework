import { sql } from 'kysely';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { type Seed, Seeder } from '../../src/data/seeder.ts';
import { Storage } from '../../src/data/storage.ts';

const User = z.object({ id: z.int(), email: z.string(), name: z.string() });

test('the rows are created in order, and counted by name', async () => {
  const database = new Database('sqlite::memory:');
  const seeder = new Seeder(database);

  await sql`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, name TEXT)`.execute(database.queries);

  const users = seeder.storage.table('users', User, { unique: ['email'] });
  const create = async (name: string, number: number): Promise<void> => {
    await users.create({ email: `user${String(number)}@example.com`, name });
  };

  await seeder.add('users', 3, (fake, number) => create(fake.name(), number));

  const again = seeder.add('users', 2, (fake) => create(fake.name(), 3));

  await expect(again).rejects.toThrow('The email field is already taken.');
  expect(seeder.counts).toEqual({ users: 3 });
  expect((await users.find(3)).email).toBe('user3@example.com');
});

test('the seeds run in order, and one that is refused leaves nothing', async () => {
  const database = new Database('sqlite::memory:');
  const storage = new Storage(database);

  await sql`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, name TEXT)`.execute(storage.queries);

  const users = storage.table('users', User);
  const seed: Seed = (seeder) => seeder.add('users', 1, () => users.create({ email: 'a', name: 'a' }));

  await expect(Seeder.run(database, [seed, () => Promise.reject(new Error('stopped'))])).rejects.toThrow('stopped');
  expect(await users.first({})).toBeUndefined();
  expect(await Seeder.run(database, [seed, seed])).toEqual({ users: 2 });
});
