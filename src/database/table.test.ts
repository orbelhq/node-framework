import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'bun:test';

import type { Page } from './page.ts';
import { Table } from './table.ts';

interface User {
  readonly email: string;
  readonly name: string;
  readonly active?: boolean;
  readonly bio?: string | null;
}

const ada = { email: 'ada@example.com', name: 'Ada', active: true };
const alan = { email: 'alan@example.com', name: 'Alan', active: false };
const firstPage = { number: 1, size: 20 };

function openUsers(sqlite = new DatabaseSync(':memory:')): Table<User> {
  return new Table<User>({ sqlite, transaction: (work) => work() }, { name: 'users', unique: ['email', 'bio'] });
}

function usersWith(...rows: readonly User[]): Table<User> {
  const users = openUsers();

  rows.forEach((row) => users.create(row));

  return users;
}

test('a row is created with an id, found, changed and deleted', () => {
  const users = usersWith(alan);

  expect(users.create(ada)).toEqual({ ...ada, id: 2 });
  expect(users.update(2, { name: 'Ada L' })).toEqual({ ...ada, name: 'Ada L', id: 2 });
  expect(users.find(2).name).toBe('Ada L');
  users.delete(2);
  expect(users.count()).toBe(1);
});

test('an id is never given twice', () => {
  const users = usersWith(ada);

  users.delete(1);

  expect(users.create(ada).id).toBe(2);
});

test('an unknown id is an error for find, update and delete', () => {
  const users = openUsers();
  const find = (): unknown => users.find(9);
  const change = (): unknown => users.update(9, { name: 'x' });
  const remove = (): void => {
    users.delete(9);
  };

  expect(find).toThrow('Nothing in users has the id 9.');
  expect(change).toThrow('Nothing in users has the id 9.');
  expect(remove).toThrow('Nothing in users has the id 9.');
});

test('a unique value is refused twice, on a creation and on a change', () => {
  const users = usersWith(ada, alan);
  const create = (): unknown => users.create({ ...ada, name: 'Other' });
  const change = (): unknown => users.update(2, { email: ada.email });

  expect(create).toThrow('The email field is already taken.');
  expect(change).toThrow('The email field is already taken.');
  expect(users.update(1, { email: ada.email }).id).toBe(1);
});

test('two rows may both miss a unique value', () => {
  expect(usersWith({ ...ada, bio: null }, { ...alan, bio: null }).count({ where: { bio: null } })).toBe(2);
});

test('an error of the database itself is not a taken value', () => {
  const sqlite = new DatabaseSync(':memory:');
  const users = openUsers(sqlite);
  const create = (): unknown => users.create(ada);

  sqlite.exec('PRAGMA query_only = ON');

  expect(create).toThrow('readonly');
});

function namesOf(page: Page<User>): readonly string[] {
  return page.rows.map(({ name }) => name);
}

test('a list is filtered, and a filter that was not sent is left out', () => {
  const users = usersWith(ada, alan);
  const filters = [{ name: 'Ada' }, { active: false }, {}, { name: undefined }];

  expect(filters.map((where) => namesOf(users.list(firstPage, { where })))).toEqual([
    ['Ada'],
    ['Alan'],
    ['Ada', 'Alan'],
    ['Ada', 'Alan'],
  ]);
});

test('a list is sorted and cut in pages', () => {
  const users = usersWith(ada, alan, { email: 'c@example.com', name: 'Ada' });
  const pages = [1, 2, 3].map((number) => users.list({ number, size: 2 }, { sort: '-name' }));

  expect(pages.map(namesOf)).toEqual([['Alan', 'Ada'], ['Ada'], []]);
  expect(pages[0]).toHaveProperty('rows.1.id', 1);
  expect(pages[1]).toHaveProperty('meta', { page: 2, per_page: 2, total: 3, last_page: 2 });
});

test('the first row of a selection may be missing', () => {
  const users = usersWith(ada, alan);

  expect(users.first({ sort: '-id' })).toMatchObject(alan);
  expect(users.first({ where: { name: 'x' } })).toBeUndefined();
});

test('a hostile value is only a value', () => {
  const users = usersWith(ada);

  expect(users.list(firstPage, { where: { name: "' OR 1=1 --" } }).rows).toEqual([]);
});
