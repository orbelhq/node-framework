import { sql } from 'kysely';
import { expect, test } from 'bun:test';

import { Database } from '../../src/database/index.ts';
import { type Seed, Seeder } from '../../src/data/seeder.ts';

async function openDatabase(): Promise<Database> {
  const database = new Database('sqlite::memory:');

  await sql`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT)`.execute(database.queries);

  return database;
}

async function emailsOf({ queries }: Database): Promise<readonly unknown[]> {
  return (await queries.selectFrom('users').select('email').execute()).map(({ email }) => email);
}

test('the rows are created in order, and counted by name', async () => {
  const database = await openDatabase();
  const seeder = new Seeder(database);
  const create = (name: string, number: number): Promise<unknown> =>
    seeder.database.queries
      .insertInto('users')
      .values({ email: `user${String(number)}@example.com`, name })
      .execute();

  await seeder.add('users', 3, (fake, number) => create(fake.name(), number));

  const again = seeder.add('users', 2, (fake) => create(fake.name(), 3));

  await expect(again).rejects.toThrow('conflicts with what is stored');
  expect(seeder.counts).toEqual({ users: 3 });
  expect(await emailsOf(database)).toEqual(['user1@example.com', 'user2@example.com', 'user3@example.com']);
});

test('the seeds run in order, and one that is refused leaves nothing', async () => {
  const database = await openDatabase();
  const seed: Seed = (seeder) =>
    seeder.add('users', 1, () => seeder.database.queries.insertInto('users').values({ name: 'a' }).execute());

  await expect(Seeder.run(database, [seed, () => Promise.reject(new Error('stopped'))])).rejects.toThrow('stopped');
  expect(await emailsOf(database)).toEqual([]);
  expect(await Seeder.run(database, [seed, seed])).toEqual({ users: 2 });
});
