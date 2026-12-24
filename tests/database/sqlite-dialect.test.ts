import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, sql } from 'kysely';
import { expect, test } from 'bun:test';

import type { Queries } from '../../src/database/driver.ts';
import { SqliteDialectFile } from '../../src/database/sqlite-dialect.ts';

const timeouts = { acquire: 1, query: 1 };

function open(path = ':memory:'): { readonly file: SqliteDialectFile; readonly queries: Queries } {
  const file = new SqliteDialectFile(path);

  return { file, queries: new Kysely({ dialect: file.dialect(timeouts) }) };
}

test('the tables are described', async () => {
  const { queries } = open();

  await sql`CREATE TABLE users (id INTEGER PRIMARY KEY)`.execute(queries);
  expect(await queries.introspection.getTables()).toMatchObject([{ name: 'users' }]);
});

test('a request that waits too long for the connection is refused, and the next one is served', async () => {
  const { queries } = open();
  const free = Promise.withResolvers<undefined>();
  const holding = queries.transaction().execute(() => free.promise);
  const refused = sql`SELECT 1`.execute(queries);

  await expect(refused).rejects.toMatchObject({ errcode: 5 });

  const served = sql`SELECT 1 AS one`.execute(queries);

  free.resolve(undefined);
  await holding;
  expect((await served).rows).toEqual([{ one: 1 }]);
});

test('a transaction that SQLite ended refuses what follows, instead of storing it alone', async () => {
  const { queries } = open();

  await sql`CREATE TABLE users (id INTEGER PRIMARY KEY)`.execute(queries);

  const work = queries.transaction().execute(async (transaction) => {
    await sql`INSERT INTO users VALUES (1)`.execute(transaction);
    await sql`INSERT OR ROLLBACK INTO users VALUES (1)`.execute(transaction).catch(() => undefined);
    await sql`INSERT INTO users VALUES (2)`.execute(transaction);
  });

  await expect(work).rejects.toThrow('SQLite ended the transaction');
  expect((await sql`SELECT id FROM users`.execute(queries)).rows).toEqual([]);
});

test('a transaction that fails is undone, and a stream that is left early frees the file', async () => {
  const { queries } = open();

  await sql`CREATE TABLE users AS SELECT 1 AS id UNION ALL SELECT 2`.execute(queries);

  const work = queries.transaction().execute(async (transaction) => {
    await transaction.deleteFrom('users').execute();
    throw new Error('refused');
  });

  await expect(work).rejects.toThrow('refused');

  for await (const row of queries.selectFrom('users').selectAll().stream(1)) {
    expect(row).toEqual({ id: 1 });
    break;
  }

  await sql`DROP TABLE users`.execute(queries);
});

test('a savepoint undoes a part of a transaction, or keeps it', async () => {
  const { queries } = open();
  const start = await queries.startTransaction().execute();

  await sql`CREATE TABLE users (id INTEGER)`.execute(start);

  const undone = await start.savepoint('undone').execute();

  await sql`INSERT INTO users VALUES (1)`.execute(undone);
  await undone.rollbackToSavepoint('undone').execute();

  const kept = await start.savepoint('kept').execute();

  await sql`INSERT INTO users VALUES (2)`.execute(kept);
  await kept.releaseSavepoint('kept').execute();
  await start.commit().execute();
  expect(await queries.selectFrom('users').selectAll().execute()).toEqual([{ id: 2 }]);
});

test('a file whose thread stopped has a new one, that reads what was stored', async () => {
  const { file, queries } = open(join(mkdtempSync(join(tmpdir(), 'orbel-')), 'a.sqlite'));

  await sql`CREATE TABLE users AS SELECT 1 AS id`.execute(queries);
  await file.connection().thread.close();
  expect((await sql`SELECT id FROM users`.execute(queries)).rows).toEqual([{ id: 1 }]);
  await queries.destroy();
});
