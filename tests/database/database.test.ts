import { sql } from 'kysely';
import { expect, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import type { DatabaseDriver } from '../../src/database/driver.ts';
import { sqlite } from '../../src/database/sqlite.ts';

const inMemory = { ...sqlite, schemes: ['other'], open: () => sqlite.open('sqlite::memory:') };

test('a database answers, until it is closed', async () => {
  const database = new Database('sqlite::memory:');

  await database.ping();
  await database.close();
  await expect(database.ping()).rejects.toThrow();
});

test('the project gives the drivers that it uses, and an error never shows the password', () => {
  const driver = { ...inMemory, name: 'other' };
  const open = (): unknown => new Database('postgres://ada:secret@localhost/shop', [driver]);

  expect(new Database('other://shop', [driver]).driver.name).toBe('other');
  expect(open).toThrow('No driver opens a DATABASE_URL in postgres:');
  expect(open).not.toThrow('secret');
});

test('the migrations use the connections for scripts of a driver that has them, and close them', async () => {
  const opened: string[] = [];
  const openForScripts = (url: string): ReturnType<typeof sqlite.open> => {
    opened.push(url);

    return inMemory.open();
  };
  const database = new Database('sqlite::memory:', []);
  const scripted = new Database('other://shop', [{ ...inMemory, openForScripts }]);

  expect([await database.migrate('none'), await scripted.migrate('none'), opened]).toEqual([[], [], ['other://shop']]);
});

// Foreign keys that make a cycle, a view, a virtual table with its own tables, and a name to quote.
const filled = `CREATE TABLE teams (id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id INTEGER REFERENCES users (id));
  CREATE TABLE users (id INTEGER PRIMARY KEY, team_id INTEGER REFERENCES teams (id));
  INSERT INTO teams (id) VALUES (1); INSERT INTO users VALUES (1, 1); UPDATE teams SET lead_id = 1;
  CREATE VIEW leads AS SELECT lead_id FROM teams; CREATE VIRTUAL TABLE pages USING fts5(body);
  CREATE TABLE "a ""b""" (id INTEGER);`;

test('erasing a database of SQLite leaves nothing, and its foreign keys on', async () => {
  const connection = sqlite.open('sqlite::memory:');
  const database = new Database('other://shop', [{ ...inMemory, open: () => connection }]);

  await connection.runScript(database.queries, filled);
  await database.erase();
  await database.erase();

  const { rows: left } = await sql`SELECT name FROM sqlite_master WHERE name <> 'sqlite_sequence'`.execute(
    database.queries,
  );
  const { rows: keys } = await sql`PRAGMA foreign_keys`.execute(database.queries);

  expect([left, keys]).toEqual([[], [{ foreign_keys: 1 }]]);
});

test('a driver without an eraser erases nothing', async () => {
  const driver: DatabaseDriver = { ...inMemory };

  Reflect.deleteProperty(driver, 'eraser');
  await expect(new Database('other://shop', [driver]).erase()).rejects.toThrow('The driver of sqlite has no eraser');
});

test('an error that has a code and no message is said by its code', async () => {
  const failure = Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' });
  const connection = sqlite.open('sqlite::memory:');
  const failing = { init: () => Promise.reject(failure) };
  const dialect = Object.assign(connection.dialect, { createDriver: () => failing });
  const database = new Database('other://shop', [{ ...inMemory, open: () => ({ ...connection, dialect }) }]);

  await expect(database.ping()).rejects.toThrow('The database of DATABASE_URL does not answer: ECONNREFUSED');
});

test('the driver says how a row is added or changed, on conflict of its id unless it does', () => {
  const silent = { ...inMemory };
  const spoken: DatabaseDriver = { ...inMemory, upsert: (insertion) => insertion.ignore() };

  Reflect.deleteProperty(silent, 'upsert');

  const texts = [silent, spoken].map((driver) => {
    const database = new Database('other://shop', [driver]);

    return database.upsert(database.queries.insertInto('sessions').values({ id: 'a' }), {}).compile().sql;
  });

  expect(texts).toEqual([
    'insert into "sessions" ("id") values (?) on conflict ("id") do nothing',
    'insert or ignore into "sessions" ("id") values (?)',
  ]);
});
