import { sql } from 'kysely';
import { expect, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import type { DatabaseDriver, Queries } from '../../src/database/driver.ts';
import { sqlite } from '../../src/database/sqlite.ts';

const inMemory = { ...sqlite, schemes: ['other'], open: () => sqlite.open('sqlite::memory:') };

test('a database answers, until it is closed', async () => {
  const database = new Database('sqlite::memory:');

  await database.ping();
  await database.close();
  await expect(database.ping()).rejects.toThrow();
});

test('a ping that finds a server which only reads has its connections replaced', async () => {
  let renewals = 0;
  const connection = sqlite.open('sqlite::memory:');
  const renew = (): void => {
    renewals += 1;
  };
  const open = (): typeof connection => ({ ...connection, renew });
  const pinged = async (access: string): Promise<unknown> => {
    const database = new Database('other://shop', [{ ...inMemory, open, access: `SELECT '${access}' AS access` }]);

    await database.ping();

    return [database.access, renewals];
  };

  expect([await pinged('read_write'), await pinged('read_only')]).toEqual([
    ['read_write', 0],
    ['read_only', 1],
  ]);
});

test('a refused write is an outage when the server says that it only reads, and a mistake otherwise', async () => {
  const told: string[] = [];
  const driver = { ...inMemory, access: 'SELECT access FROM modes', isReadOnly: () => true };
  const database = new Database('other://shop', [driver], { onAccess: (access) => told.push(access) });
  const outageWith = async (access: string): Promise<unknown> => {
    await sql`UPDATE modes SET access = ${access}`.execute(database.queries);

    const refused: unknown = await sql`REFUSED`.execute(database.queries).catch((error: unknown) => error);

    return database.outageOf(refused);
  };

  await sql`CREATE TABLE modes AS SELECT '' AS access`.execute(database.queries);
  expect([await outageWith('read_write'), await outageWith('read_only'), await outageWith('read_write')]).toEqual([
    undefined,
    'busy',
    undefined,
  ]);
  expect(told).toEqual(['read_only', 'read_write']);
});

type Work = (queries: Queries) => Promise<unknown>;

const refusedWorks: Readonly<Record<string, Work>> = {
  'with a signal': (queries) =>
    queries
      .insertInto('none')
      .values({ id: 1 })
      .execute({ signal: AbortSignal.timeout(9000) }),
  'in a transaction': (queries) => queries.transaction().execute((transaction) => sql`REFUSED`.execute(transaction)),
  'in a transaction ended by hand': async (queries) => {
    const transaction = await queries.startTransaction().execute();

    try {
      await sql`REFUSED`.execute(transaction);
    } finally {
      await transaction.rollback().execute();
    }
  },
  'after a transaction': async (queries) => {
    await queries.transaction().execute((transaction) => sql`SELECT 1`.execute(transaction));
    await sql`REFUSED`.execute(queries);
  },
  'at the end of a transaction': (queries) =>
    queries.transaction().execute((transaction) => sql`INSERT INTO seats (hall) VALUES (1)`.execute(transaction)),
};

test.each(Object.entries(refusedWorks))('a write refused %s is an outage too', async (_, work) => {
  const driver = { ...inMemory, access: `SELECT 'read_only' AS access`, isReadOnly: () => true };
  const database = new Database('other://shop', [driver]);

  await sql`CREATE TABLE halls (id INTEGER PRIMARY KEY)`.execute(database.queries);
  await sql`CREATE TABLE seats (hall INTEGER REFERENCES halls (id) DEFERRABLE INITIALLY DEFERRED)`.execute(
    database.queries,
  );

  const refused: unknown = await work(database.queries).catch((error: unknown) => error);

  expect(database.outageOf(refused)).toBe('busy');
  await database.close();
});

test('the server says whether it only reads after the transaction', async () => {
  const told: string[] = [];
  const driver = { ...inMemory, access: 'SELECT access FROM modes', isReadOnly: () => true };
  const database = new Database('other://shop', [driver], { onAccess: (access) => told.push(access) });

  await sql`CREATE TABLE modes AS SELECT 'read_only' AS access`.execute(database.queries);

  const refused: unknown = await database
    .transaction(async () => {
      await sql`UPDATE modes SET access = 'read_write'`.execute(database.queries);
      await sql`REFUSED`.execute(database.queries);
    })
    .catch((error: unknown) => error);

  expect([database.outageOf(refused), told]).toEqual(['busy', ['read_only']]);
  await database.close();
});

test('a server that does not say whether it only reads leaves the error as it is', async () => {
  const database = new Database('other://shop', [{ ...inMemory, access: 'SILENT', isReadOnly: () => true }]);

  await expect(sql`REFUSED`.execute(database.queries)).rejects.toThrow('REFUSED');
  await database.close();
});

test('a table that the API needs is missed by its name', async () => {
  const database = new Database('sqlite::memory:');

  await database.checkTables();
  database.expires('counters');
  await expect(database.checkTables()).rejects.toThrow('The API needs the table counters and cannot read it');
  await sql`CREATE TABLE counters (id INTEGER)`.execute(database.queries);
  await database.checkTables();
  await database.close();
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
  const failing = Object.assign(connection.dialect.createDriver(), { init: () => Promise.reject(failure) });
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

async function openTags(): Promise<{ readonly database: Database; readonly add: (name: string) => Promise<unknown> }> {
  const database = new Database('sqlite::memory:');

  await sql`CREATE TABLE tags (name TEXT)`.execute(database.queries);

  return { database, add: (name) => database.queries.insertInto('tags').values({ name }).execute() };
}

test('a transaction stores its writes together, those of the one inside it included', async () => {
  const { database, add } = await openTags();

  await database.transaction(async () => {
    await add('jazz');
    await database.transaction(() => add('live'));
  });

  expect(await database.queries.selectFrom('tags').selectAll().execute()).toEqual([{ name: 'jazz' }, { name: 'live' }]);
});

test('a transaction that throws stores nothing, nor the one inside it', async () => {
  const { database, add } = await openTags();
  const refused = database.transaction(async () => {
    await add('jazz');
    await database.transaction(() => add('live'));
    throw new Error('sold out');
  });

  await expect(refused).rejects.toThrow('sold out');
  expect(await database.queries.selectFrom('tags').selectAll().execute()).toEqual([]);
});
