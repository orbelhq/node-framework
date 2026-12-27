import { sql } from 'kysely';
import { expect, test } from 'bun:test';

import { ServerAccess } from '../../src/database/access.ts';
import { Database } from '../../src/database/database.ts';
import type { Access } from '../../src/database/driver.ts';
import { sqlite } from '../../src/database/sqlite.ts';

test('who listens hears each change of the server, once', async () => {
  const told: Access[] = [];
  const { queries } = new Database('sqlite::memory:');
  const driver = { ...sqlite, access: 'SELECT access FROM modes' };
  const access = new ServerAccess(driver, sqlite.open('sqlite::memory:'), (now) => told.push(now));

  await sql`CREATE TABLE modes AS SELECT 'read_write' AS access`.execute(queries);
  expect(access.last).toBeUndefined();

  for (const now of ['read_write', 'read_only', 'read_only', 'read_write']) {
    await sql`UPDATE modes SET access = ${now}`.execute(queries);
    await access.ping(queries);
  }

  expect([told, access.last]).toEqual([['read_only', 'read_write'], 'read_write']);
});

test('without an error of a server that only reads, nothing is asked', async () => {
  const access = new ServerAccess(sqlite, sqlite.open('sqlite::memory:'));
  const execute = (): Promise<never> => Promise.reject(new Error('asked'));

  expect(await access.refusalsOf([new Error('REFUSED')], execute)).toEqual([]);
});
