import { type CompiledQuery, sql } from 'kysely';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Storage } from '../../src/data/index.ts';
import { Database } from '../../src/database/database.ts';
import type { DatabaseDriver, Queries } from '../../src/database/driver.ts';
import { Replica } from '../../src/database/replica.ts';
import { sqlite } from '../../src/database/sqlite.ts';

const Report = z.object({ id: z.int(), pages: z.int() });
const refusal = 'The replica only reads';

// Each side of this driver opens its own memory, so that a test sees which one it reads.
const inMemory = (): ReturnType<DatabaseDriver['open']> => sqlite.open('sqlite::memory:');
const server: DatabaseDriver = { ...sqlite, schemes: ['server', 'serverql'], open: inMemory, openReplica: inMemory };

async function fill(queries: Queries, ids: readonly number[]): Promise<void> {
  await sql`CREATE TABLE reports (id INTEGER PRIMARY KEY, pages INTEGER)`.execute(queries);

  for (const id of ids) {
    await sql`INSERT INTO reports (id, pages) VALUES (${id}, 9)`.execute(queries);
  }
}

async function idsOf(storage: Storage): Promise<readonly number[]> {
  const page = await storage.table('reports', Report).paginate({ number: 1, size: 9 });

  return page.rows.map(({ id }) => id);
}

async function openAlone(): Promise<Database> {
  const database = new Database('sqlite::memory:');

  await fill(database.queries, [1]);

  return database;
}

test('without a replica, the database itself is read', async () => {
  const database = await openAlone();
  const { replica } = new Storage(database);

  expect([await idsOf(replica), await idsOf(replica.replica)]).toEqual([[1], [1]]);
  await database.close();
  await expect(idsOf(replica)).rejects.toThrow();
});

test('a replica is read, but in a transaction of the database, whose changes it has not', async () => {
  const database = new Database('server://main', [server], { readUrl: 'serverql://replica' });
  const storage = new Storage(database);

  await fill(database.queries, [1, 2]);
  await fill(database.replica.queries, [1]);

  const inside = await storage.transaction(() => idsOf(storage.replica));

  const write = (): Promise<unknown> => storage.replica.table('reports', Report).create({ pages: 3 });

  expect([await idsOf(storage), await idsOf(storage.replica), inside]).toEqual([[1, 2], [1], [1, 2]]);
  await expect(write()).rejects.toThrow(refusal);
  await expect(storage.transaction(write)).rejects.toThrow(refusal);
  await database.close();
  await expect(idsOf(storage.replica)).rejects.toThrow();
});

test('no table and no transaction writes on a replica', async () => {
  const { replica } = new Storage(await openAlone());
  const reports = replica.table('reports', Report);
  const work = (): Promise<unknown> => Promise.resolve();

  await expect(reports.create({ pages: 3 })).rejects.toThrow(refusal);
  await expect(reports.update(1, { pages: 3 })).rejects.toThrow(refusal);
  await expect(reports.delete(1)).rejects.toThrow(refusal);
  await expect(replica.transaction(work)).rejects.toThrow(refusal);
  expect(await idsOf(replica)).toEqual([1]);
});

const none = { rows: [] };
const compiled = (query: { compile: () => CompiledQuery }) => (): unknown => query.compile();

test('no query writes on a replica, nor the `WITH` of one', async () => {
  const { replica } = await openAlone();
  const { queries } = replica;
  const written = queries.with('added', (made) => made.insertInto('reports').values({ id: 2 }).returningAll());
  const read = queries.with('kept', (made) => made.selectFrom('reports').selectAll());

  expect(compiled(written.selectFrom('added').selectAll())).toThrow(refusal);
  expect(compiled(queries.deleteFrom('reports'))).toThrow(refusal);
  expect(compiled(queries.schema.dropTable('reports'))).toThrow(refusal);
  expect(await read.selectFrom('kept').select('id').execute()).toEqual([{ id: 1 }]);
  expect(await sql`SELECT 1 WHERE 1 = 0`.execute(queries)).toMatchObject(none);
});

test('a replica is on a server of the same kind as its database, at a URL', () => {
  const open = (url: string, readUrl: string) => (): unknown => new Database(url, [server], { readUrl });
  const kind = 'DATABASE_READ_URL names a replica of DATABASE_URL, on a server of the same kind';

  expect(open('sqlite::memory:', 'sqlite::memory:')).toThrow(kind);
  expect(open('server://main', 'sqlite::memory:')).toThrow(kind);
  expect(open('server://main', 'secret')).toThrow(kind);
  expect(open('server://main', 'server://ada:secret@main:none')).toThrow('DATABASE_READ_URL is not a URL.');
  expect(open('server://main', 'server:ada:secret')).toThrow('DATABASE_READ_URL is not a URL.');
  expect(new Database('server://main', [server]).replica).toBeInstanceOf(Replica);
});
