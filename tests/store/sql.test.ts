import { MysqlAdapter, sql } from 'kysely';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Database, type DatabaseDriver } from '../../src/database/index.ts';
import { SqlTables } from '../../src/store/sql.ts';
import { Storage } from '../../src/store/storage.ts';

const User = z.object({ id: z.int(), email: z.string() });

const createUsers = sql`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE)`;

async function newDatabase(): Promise<Database> {
  const database = new Database('sqlite::memory:');

  await createUsers.execute(database.queries);

  return database;
}

test('a constraint that no check foresaw is a conflict', async () => {
  const users = new Storage(new SqlTables(await newDatabase())).table('users', User);

  await users.create({ email: 'ada@example.com' });
  await expect(users.create({ email: 'ada@example.com' })).rejects.toThrow('conflicts with what is stored');
});

test('another error of the database is not a conflict', async () => {
  const database = await newDatabase();
  const users = new Storage(new SqlTables(database)).table('users', User);

  await sql`PRAGMA query_only = ON`.execute(database.queries);
  await expect(users.create({ email: 'ada@example.com' })).rejects.toThrow('readonly');
});

const { driver: sqlite } = new Database('sqlite::memory:');

/** SQLite, whose driver gives the last id as MySQL does, instead of the new row. */
const withoutReturning: DatabaseDriver = {
  ...sqlite,
  schemes: ['mysql'],
  open: () => {
    const { dialect, runScript } = sqlite.open('sqlite::memory:');

    return { runScript, dialect: Object.assign(dialect, { createAdapter: () => new MysqlAdapter() }) };
  },
};

test('a database that gives the last id finds the new row with it', async () => {
  const database = new Database('mysql://localhost', [withoutReturning]);

  await createUsers.execute(database.queries);

  const users = new Storage(new SqlTables(database)).table('users', User);

  expect(await users.create({ email: 'ada@example.com' })).toEqual({ id: 1, email: 'ada@example.com' });
});
