import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, sql } from 'kysely';
import { expect, test } from 'bun:test';

import type { Queries } from '../../src/database/driver.ts';
import { sqlite, useWriteAheadLog } from '../../src/database/sqlite.ts';

function open(url: string): Queries {
  return new Kysely({ dialect: sqlite.open(url).dialect });
}

test('the file is created by the first query, with its folder', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));
  const queries = open(`sqlite://${folder}/storage/database.sqlite`);

  expect(readdirSync(folder)).toEqual([]);
  expect((await sql<object>`PRAGMA journal_mode`.execute(queries)).rows).toEqual([{ journal_mode: 'wal' }]);
  expect(readdirSync(join(folder, 'storage'))).toContain('database.sqlite');
  await queries.destroy();
});

test('a query reads, writes and streams, and a boolean is 0 or 1', async () => {
  const queries = open('sqlite::memory:');

  await sql`CREATE TABLE flags (id INTEGER PRIMARY KEY, active INTEGER)`.execute(queries);

  const { insertId } = await queries.insertInto('flags').values({ active: true }).executeTakeFirstOrThrow();
  const selection = queries.selectFrom('flags').selectAll();

  expect([insertId, await selection.execute()]).toEqual([1n, [{ id: 1, active: 1 }]]);
  expect(await Array.fromAsync(selection.stream())).toEqual([{ id: 1, active: 1 }]);
});

function refusal(errcode: number): Error {
  return Object.assign(new Error(`refused: ${String(errcode)}`), { errcode });
}

test('the log of a new file is asked for again when other processes ask for it too', () => {
  const answers = [refusal(5), undefined];
  const ask = (): void => {
    const error = answers.shift();

    if (error !== undefined) {
      throw error;
    }
  };

  useWriteAheadLog({ exec: ask });
  expect(answers).toEqual([]);
  answers.push(refusal(5), refusal(10));
  expect(() => {
    useWriteAheadLog({ exec: ask }, Date.now());
  }).toThrow('refused: 5');
  expect(() => {
    useWriteAheadLog({ exec: ask });
  }).toThrow('refused: 10');
});

async function errorOf(query: Promise<unknown>): Promise<unknown> {
  return query.then(() => undefined).catch((error: unknown) => error);
}

test('a constraint is a conflict, and another error is not', async () => {
  const queries = open('sqlite::memory:');

  await sql`CREATE TABLE users (email TEXT UNIQUE)`.execute(queries);
  await queries.insertInto('users').values({ email: 'a' }).execute();

  const taken = await errorOf(queries.insertInto('users').values({ email: 'a' }).execute());
  const unknown = await errorOf(queries.insertInto('users').values({ name: 'a' }).execute());

  expect([sqlite.isConflict(taken), sqlite.isConflict(unknown)]).toEqual([true, false]);
});
