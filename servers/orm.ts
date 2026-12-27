// An ORM, Drizzle, on the connection of a transaction, on the server that DATABASE_URL names, PostgreSQL or MySQL.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, beforeEach, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { sql } from 'kysely';
import type { PoolConnection } from 'mysql2';
import type { PoolClient } from 'pg';
import { z } from 'zod';

import { ConflictError, Storage } from '@orbel/framework/data';
import { Database } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';

const url = String(process.env['DATABASE_URL']);
const database = new Database(url, [postgres, mysql]);
const admin = new Database(url, [postgres, mysql]);
const isMysql = database.driver.name === 'mysql';
const { queries } = database;

type Columns = Readonly<Record<string, object>>;
type MakeTable = (name: string, columns: Columns) => Columns;
type MakeColumn = (name: string, options?: { readonly length: number }) => object;

/** What these tests use of Drizzle. */
interface Orm {
  transaction(work: (orm: Orm) => Promise<unknown>): Promise<unknown>;
  execute(statement: object): Promise<unknown>;
  insert(table: Columns): { values(row: object): Promise<unknown> };
  select(): { from(table: Columns): { innerJoin(other: Columns, on: object): Promise<unknown> } };
}

// `import` would have the compiler read the declarations of Drizzle, which TypeScript 6 refuses: `skipLibCheck` is off.
const load = createRequire(import.meta.url);
const { eq, sql: ormSql } = load('drizzle-orm') as {
  readonly eq: (left: unknown, right: unknown) => object;
  readonly sql: { readonly raw: (text: string) => object };
};
const rename = (id: number): object =>
  ormSql.raw(`UPDATE orm_authors SET name = 'n${String(id)}' WHERE id = ${String(id)}`);
const { drizzle } = load(isMysql ? 'drizzle-orm/mysql2' : 'drizzle-orm/node-postgres') as {
  drizzle: (options: { readonly client: object }) => Orm;
};
const core = load(isMysql ? 'drizzle-orm/mysql-core' : 'drizzle-orm/pg-core') as Record<string, unknown>;
const table = core[isMysql ? 'mysqlTable' : 'pgTable'] as MakeTable;
const integer = core[isMysql ? 'int' : 'integer'] as MakeColumn;
const varchar = core['varchar'] as MakeColumn;

const ormAuthors = table('orm_authors', { id: integer('id'), name: varchar('name', { length: 80 }) });
const ormBooks = table('orm_books', {
  id: integer('id'),
  name: varchar('name', { length: 80 }),
  author: integer('author'),
});

// The table numbers its own rows from 1.
const ada = { id: 9, name: 'Ada' };
const notes = { id: 7, name: 'Notes', author: 9 };

/** Runs a work of the ORM on the connection of the transaction. */
function withOrm<R>(work: (orm: Orm) => Promise<R>): Promise<R> {
  return isMysql
    ? database.connection((connection: PoolConnection) => work(drizzle({ client: connection.promise() })))
    : database.connection((client: PoolClient) => work(drizzle({ client })));
}

const addWithOrm = (): Promise<unknown> => withOrm(async (orm) => await orm.insert(ormAuthors).values(ada));
const joinWithOrm = (): Promise<unknown> =>
  withOrm(
    async (orm) => await orm.select().from(ormBooks).innerJoin(ormAuthors, eq(ormBooks['author'], ormAuthors['id'])),
  );

const authors = new Storage(database).table('orm_authors', z.object({ id: z.int(), name: z.string() }));
const addWithoutOrm = (): Promise<unknown> => authors.create({ name: 'Ada' });

/** What a write without the ORM and one with it end with, each in a transaction of its own. */
async function failuresOf(before: () => Promise<void>): Promise<readonly unknown[]> {
  const failures: unknown[] = [];

  for (const add of [addWithoutOrm, addWithOrm]) {
    const adding = database.transaction(async () => {
      await before();
      await add();
    });

    failures.push(await adding.then(String, (error: unknown) => error));
  }

  return failures;
}

const key = isMysql ? 'INT AUTO_INCREMENT' : 'SERIAL';

beforeEach(async () => {
  await sql`DROP TABLE IF EXISTS orm_authors, orm_books`.execute(queries);
  await sql`CREATE TABLE orm_authors (id ${sql.raw(key)} PRIMARY KEY, name VARCHAR(80) UNIQUE)`.execute(queries);
  await sql`CREATE TABLE orm_books (id INTEGER PRIMARY KEY, name VARCHAR(80), author INTEGER)`.execute(queries);
});

async function countAuthors(): Promise<number> {
  return (await database.queries.selectFrom('orm_authors').select('id').execute()).length;
}

await test('what an ORM writes in a transaction is stored with it, and goes when it is cancelled', async () => {
  const cancelled = database.transaction(async () => {
    await addWithOrm();
    assert.equal(await countAuthors(), 1);

    throw new Error('cancelled');
  });

  await assert.rejects(cancelled, /cancelled/);
  assert.equal(await countAuthors(), 0);
  await database.transaction(addWithOrm);
  assert.equal(await countAuthors(), 1);
});

const nora = { id: 10, name: 'Nora' };

async function addAndFail(orm: Orm): Promise<void> {
  await orm.insert(ormAuthors).values(nora);
  throw new Error('undone');
}

/** Adds Ada, then Nora in a transaction of the ORM that fails, then Nora again in one that ends well. */
async function addInParts(): Promise<void> {
  await addWithOrm();
  await assert.rejects(
    withOrm((orm) => orm.transaction(addAndFail)),
    /undone/,
  );
  await withOrm((orm) => orm.transaction((inner) => inner.insert(ormAuthors).values({ ...nora, id: 11 })));
}

await test('the transaction of an ORM is undone alone, and the one of Orbel undoes both', async () => {
  const cancelled = database.transaction(async () => {
    await addInParts();
    throw new Error('cancelled');
  });

  await assert.rejects(cancelled, /cancelled/);
  assert.equal(await countAuthors(), 0);
  await database.transaction(addInParts);

  const stored = await queries.selectFrom('orm_authors').select('id').orderBy('id').execute();

  assert.deepEqual(stored, [{ id: 9 }, { id: 11 }]);
});

type Turn = PromiseWithResolvers<undefined>;

/** Holds a row, then the one of the other transaction once this one holds it. */
async function holdBoth(orm: Orm, own: number, turns: readonly [own: Turn, other: Turn]): Promise<void> {
  await orm.execute(rename(own));
  turns[0].resolve(undefined);
  await turns[1].promise;
  await orm.execute(rename(3 - own));
}

function holdInParts(own: number, turns: readonly [own: Turn, other: Turn]): Promise<unknown> {
  const work = (orm: Orm): Promise<unknown> => orm.transaction((inner) => holdBoth(inner, own, turns));

  return database.transaction(() => withOrm(work));
}

await test('a deadlock inside the transaction of an ORM is an outage', async () => {
  await queries.insertInto('orm_authors').values({ id: 1, name: 'Ada' }).execute();
  await queries.insertInto('orm_authors').values({ id: 2, name: 'Nora' }).execute();

  const [one, two] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const ends = await Promise.allSettled([holdInParts(1, [one, two]), holdInParts(2, [two, one])]);
  const failures = ends.filter((end) => end.status === 'rejected');

  assert.deepEqual(
    failures.map(({ reason }) => database.outageOf(reason)),
    ['busy'],
  );
});

await test('a join of two tables that name their columns alike keeps every value', async () => {
  await queries.insertInto('orm_authors').values(ada).execute();
  await queries.insertInto('orm_books').values(notes).execute();

  assert.deepEqual(await database.transaction(joinWithOrm), [{ orm_books: notes, orm_authors: ada }]);
});

await test('a duplicate is the same conflict with an ORM and without', async () => {
  await queries.insertInto('orm_authors').values(ada).execute();

  const failures = await failuresOf(() => Promise.resolve());

  assert.deepEqual(
    failures.map((failure) => failure instanceof ConflictError),
    [true, true],
  );
});

/** Has the server cut the connection of the transaction that runs. */
async function cut(): Promise<void> {
  const id = sql.raw<{ id: number }>(isMysql ? 'SELECT CONNECTION_ID() AS id' : 'SELECT pg_backend_pid() AS id');
  const { rows } = await id.execute(database.queries);
  const own = String(rows[0]?.id);

  await sql.raw(isMysql ? `KILL ${own}` : `SELECT pg_terminate_backend(${own})`).execute(admin.queries);
  await setTimeout(100);
}

await test('a database that is cut is the same outage with an ORM and without', async () => {
  const failures = await failuresOf(cut);

  assert.deepEqual(
    failures.map((failure) => [database.outageOf(failure), database.originOf(failure)]),
    [
      ['lost', 'primary'],
      ['lost', 'primary'],
    ],
  );
});

after(async () => {
  await sql`DROP TABLE IF EXISTS orm_authors, orm_books`.execute(queries);
  await database.close();
  await admin.close();
});
