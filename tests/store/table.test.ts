import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { JsonTables } from '../../src/store/json.ts';
import type { Page } from '../../src/store/page.ts';
import type { Tables } from '../../src/store/rows.ts';
import { SqlTables } from '../../src/store/sql.ts';
import { Storage } from '../../src/store/storage.ts';
import type { Table } from '../../src/store/table.ts';

const User = z.object({
  id: z.int(),
  email: z.string(),
  name: z.string(),
  active: z.boolean().optional(),
  bio: z.string().nullable().default(null),
});

type User = z.infer<typeof User>;
type Users = Table<User, z.input<typeof User>>;

const ada = { email: 'ada@example.com', name: 'Ada', active: true };
const alan = { email: 'alan@example.com', name: 'Alan', active: false };
const firstPage = { number: 1, size: 20 };

const createUsers = sql`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, active INTEGER, bio TEXT)`;

// Every test runs on both storages: the code of a project is the same.
const storages: readonly (readonly [string, () => Promise<Tables>])[] = [
  ['JSON files', () => Promise.resolve(new JsonTables(join(tmpdir(), `orbel-${randomUUID()}`)))],
  [
    'a database',
    async () => {
      const database = new Database('sqlite::memory:');

      await createUsers.execute(database.queries);

      return new SqlTables(database);
    },
  ],
];

async function usersWith(open: () => Promise<Tables>, ...rows: readonly (typeof ada)[]): Promise<Users> {
  const users = new Storage(await open()).table('users', User, { unique: ['email', 'bio'] });

  for (const row of rows) {
    await users.create(row);
  }

  return users;
}

test.each(storages)('in %s, a row is created with an id, found, changed and deleted', async (_name, open) => {
  const users = await usersWith(open, alan);

  expect(await users.create(ada)).toEqual({ ...ada, bio: null, id: 2 });
  expect(await users.update(2, { name: 'Ada L', email: undefined })).toEqual({
    ...ada,
    name: 'Ada L',
    bio: null,
    id: 2,
  });
  expect((await users.find(2)).name).toBe('Ada L');
  expect(await users.update(2, {})).toEqual(await users.find(2));
  await users.delete(2);
  expect((await users.paginate(firstPage)).meta.total).toBe(1);
});

test.each(storages)('in %s, an id is never given twice', async (_name, open) => {
  const users = await usersWith(open, ada);

  await users.delete(1);

  expect((await users.create(ada)).id).toBe(2);
});

test.each(storages)('in %s, an unknown id is an error', async (_name, open) => {
  const users = await usersWith(open);

  await expect(users.find(9)).rejects.toThrow('Nothing in users has the id 9.');
  await expect(users.update(9, { name: 'x' })).rejects.toThrow('Nothing in users has the id 9.');
  await expect(users.delete(9)).rejects.toThrow('Nothing in users has the id 9.');
});

test.each(storages)('in %s, a unique value is refused twice', async (_name, open) => {
  const users = await usersWith(open, ada, alan);

  await expect(users.create({ ...ada, name: 'Other' })).rejects.toThrow('The email field is already taken.');
  await expect(users.update(2, { email: ada.email })).rejects.toThrow('The email field is already taken.');
  expect((await users.update(1, { email: ada.email })).id).toBe(1);
});

function namesOf({ rows }: Page<User>): readonly string[] {
  return rows.map(({ name }) => name);
}

test.each(storages)('in %s, a filter that was not sent is left out', async (_name, open) => {
  const users = await usersWith(open, ada, alan);
  const namesWith = async (where: Partial<User>): Promise<unknown> =>
    namesOf(await users.paginate(firstPage, { where }));

  expect([await namesWith({ name: 'Ada' }), await namesWith({ active: false })]).toEqual([['Ada'], ['Alan']]);
  expect(namesOf(await users.paginate(firstPage, { where: { name: undefined, bio: null } }))).toEqual(['Ada', 'Alan']);
  expect(await namesWith({ name: "' OR 1=1 --" })).toEqual([]);
});

test.each(storages)('in %s, a list is sorted and cut in pages', async (_name, open) => {
  const users = await usersWith(open, ada, alan, { email: 'c@example.com', name: 'Ada', active: true });
  const pageOf = (number: number): Promise<Page<User>> => users.paginate({ number, size: 2 }, { sort: '-name' });
  const [first, second, third] = [await pageOf(1), await pageOf(2), await pageOf(3)];

  expect([first, second, third].map(namesOf)).toEqual([['Alan', 'Ada'], ['Ada'], []]);
  expect(first).toHaveProperty('rows.1.id', 1);
  expect(second).toHaveProperty('meta', { page: 2, per_page: 2, total: 3, last_page: 2 });
});

test.each(storages)('in %s, one is read by what it holds, and several by their ids', async (_name, open) => {
  const users = await usersWith(open, ada, alan);
  const found = await users.findMany([2, 9, 2]);

  expect(await users.first({ sort: '-id' })).toMatchObject(alan);
  expect(await users.first({ where: { name: 'x' } })).toBeUndefined();
  expect([[...found.keys()], found.get(2)?.name, (await users.findMany([])).size]).toEqual([[2], 'Alan', 0]);
});

test.each(storages)('in %s, a field that the model does not have is refused', async (_name, open) => {
  const users = await usersWith(open);
  const wide = { ...ada, password: 'secret' };
  const create = (): unknown => users.create(wide);

  expect(create).toThrow('The model of users has no field "password".');
  await expect(users.paginate(firstPage, { sort: 'toString' as 'name' })).rejects.toThrow('no field "toString"');
});

test.each(storages)('in %s, a row that does not fit its model is an error', async (_name, open) => {
  const tables = await open();
  const users = new Storage(tables).table('users', User);
  const renamed = new Storage(tables).table('users', z.object({ id: z.int(), title: z.string() }));

  await users.create(ada);
  await expect(renamed.find(1)).rejects.toThrow(
    'The row 1 of users does not fit its model: The title field is required.',
  );
});
