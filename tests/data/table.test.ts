import { sql } from 'kysely';
import { expect, spyOn, test } from 'bun:test';
import { z } from 'zod';

import { Database } from '../../src/database/index.ts';
import { RefusedError } from '../../src/domain/index.ts';
import type { Page } from '../../src/database/page.ts';
import { Rows } from '../../src/data/rows.ts';
import { Storage } from '../../src/data/storage.ts';
import type { Table } from '../../src/data/table.ts';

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

async function open(): Promise<Storage> {
  const database = new Database('sqlite::memory:');

  await createUsers.execute(database.queries);

  return new Storage(database);
}

async function usersWith(...rows: readonly (typeof ada)[]): Promise<Users> {
  const users = (await open()).table('users', User, { unique: ['email', 'bio'] });

  for (const row of rows) {
    await users.create(row);
  }

  return users;
}

test('a row is created with an id, found, changed and deleted', async () => {
  const users = await usersWith(alan);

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

test('an id is never given twice', async () => {
  const users = await usersWith(ada);

  await users.delete(1);

  expect((await users.create(ada)).id).toBe(2);
});

test('an unknown id is an error', async () => {
  const users = await usersWith();

  await expect(users.find(9)).rejects.toThrow('Nothing in users has the id 9.');
  await expect(users.update(9, { name: 'x' })).rejects.toThrow('Nothing in users has the id 9.');
  await expect(users.delete(9)).rejects.toThrow('Nothing in users has the id 9.');
});

test('a unique value is refused twice', async () => {
  const users = await usersWith(ada, alan);

  await expect(users.create({ ...ada, name: 'Other' })).rejects.toThrow('The email field is already taken.');
  await expect(users.update(2, { email: ada.email })).rejects.toThrow('The email field is already taken.');
  expect((await users.update(1, { email: ada.email })).id).toBe(1);
});

function namesOf({ rows }: Page<User>): readonly string[] {
  return rows.map(({ name }) => name);
}

test('a filter that was not sent is left out', async () => {
  const users = await usersWith(ada, alan);
  const namesWith = async (where: Partial<User>): Promise<unknown> =>
    namesOf(await users.paginate(firstPage, { where }));

  expect([await namesWith({ name: 'Ada' }), await namesWith({ active: false })]).toEqual([['Ada'], ['Alan']]);
  expect(namesOf(await users.paginate(firstPage, { where: { name: undefined, bio: null } }))).toEqual(['Ada', 'Alan']);
  expect(await namesWith({ name: "' OR 1=1 --" })).toEqual([]);
});

test('a list is sorted and cut in pages', async () => {
  const users = await usersWith(ada, alan, { email: 'c@example.com', name: 'Ada', active: true });
  const pageOf = (number: number): Promise<Page<User>> => users.paginate({ number, size: 2 }, { sort: '-name' });
  const [first, second, third] = [await pageOf(1), await pageOf(2), await pageOf(3)];

  expect([first, second, third].map(namesOf)).toEqual([['Alan', 'Ada'], ['Ada'], []]);
  expect(first).toHaveProperty('rows.1.id', 1);
  expect(second).toHaveProperty('meta', { page: 2, per_page: 2, total: 3, last_page: 2 });
});

test('no row is read past the last page', async () => {
  const users = await usersWith(ada, alan);
  const select = spyOn(Rows.prototype, 'select');

  try {
    const { rows, meta } = await users.paginate({ number: 1_000_000_000, size: 2 });

    expect([rows, meta]).toEqual([[], { page: 1_000_000_000, per_page: 2, total: 2, last_page: 1 }]);
    expect(select).not.toHaveBeenCalled();
  } finally {
    select.mockRestore();
  }
});

test('one is read by what it holds, and several by their ids', async () => {
  const users = await usersWith(ada, alan);
  const found = await users.findMany([2, 9, 2]);

  expect(await users.first({ sort: '-id' })).toMatchObject(alan);
  expect(await users.first({ where: { name: 'x' } })).toBeUndefined();
  expect([[...found.keys()], found.get(2)?.name, (await users.findMany([])).size]).toEqual([[2], 'Alan', 0]);
});

test('a field that the model does not have is refused', async () => {
  const users = await usersWith();
  const wide = { ...ada, password: 'secret' };
  const create = (): unknown => users.create(wide);

  expect(create).toThrow('The model of users has no field "password".');
  await expect(users.paginate(firstPage, { sort: 'toString' as 'name' })).rejects.toThrow('no field "toString"');
});

test('a value that another request took at once is named, although the check had passed', async () => {
  const users = await usersWith();
  const results = await Promise.allSettled([users.create(ada), users.create(ada)]);

  expect(results).toMatchObject([
    { status: 'fulfilled' },
    { status: 'rejected', reason: { message: 'The email field is already taken.' } },
  ]);
});

test('a constraint that no check foresaw is a conflict', async () => {
  const users = (await open()).table('users', User);

  await users.create(ada);
  await expect(users.create(ada)).rejects.toThrow('conflicts with what is stored');
});

test('a check refuses a write on the stored row', async () => {
  const users = await usersWith(ada);
  const refuse = ({ name }: User): void => {
    throw new RefusedError(`${name} changed.`);
  };

  await expect(users.update(1, { name: 'x' }, refuse)).rejects.toThrow('Ada changed.');
  await expect(users.delete(1, refuse)).rejects.toThrow('Ada changed.');
  expect((await users.find(1)).name).toBe('Ada');
});

test('a row that does not fit its model is an error', async () => {
  const storage = await open();
  const users = storage.table('users', User);
  const renamed = storage.table('users', z.object({ id: z.int(), title: z.string() }));

  await users.create(ada);
  await expect(renamed.find(1)).rejects.toThrow(
    'The row 1 of users does not fit its model: The title field is required.',
  );
});

function deactivated({ active, name }: User): { readonly active: boolean } {
  if (active !== true) {
    throw new RefusedError(`${name} is already deactivated.`);
  }

  return { active: false };
}

test('a rule gets what the request before it stored', async () => {
  const users = await usersWith(ada);
  const [first, second] = await Promise.allSettled([users.change(1, deactivated), users.change(1, deactivated)]);

  expect(first).toMatchObject({ status: 'fulfilled', value: { id: 1, name: 'Ada', active: false } });
  expect(second).toMatchObject({ status: 'rejected', reason: { message: 'Ada is already deactivated.' } });
  await expect(users.change(9, deactivated)).rejects.toThrow('Nothing in users has the id 9.');
});

const Ticket = z.object({ id: z.uuid(), seat: z.string() });
const [first, second] = ['0195f3a0-0000-7000-8000-000000000001', '0195f3a0-0000-7000-8000-000000000002'];

test('a model whose id is a text gives it, once', async () => {
  const storage = await open();

  await sql`CREATE TABLE tickets (id TEXT PRIMARY KEY, seat TEXT NOT NULL)`.execute(storage.queries);

  const tickets = storage.table('tickets', Ticket);

  expect(await tickets.create({ id: first, seat: 'A1' })).toEqual({ id: first, seat: 'A1' });
  await expect(tickets.create({ id: first, seat: 'A2' })).rejects.toThrow('The id field is already taken.');
  expect(await tickets.update(first, { seat: 'A3' })).toEqual(await tickets.find(first));
  expect(await tickets.findMany([first, second])).toEqual(new Map([[first, { id: first, seat: 'A3' }]]));
  await tickets.delete(first);
  await expect(tickets.find(first)).rejects.toThrow(`Nothing in tickets has the id ${first}.`);
});
