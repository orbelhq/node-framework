import { expect, test } from 'bun:test';
import { sql } from 'kysely';

import { Database } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { dialectOf } from '../../src/jobs/dialect.ts';
import { mysql } from '../../src/mysql/index.ts';
import { postgres } from '../../src/postgres/index.ts';

test('SQLite gives its time in milliseconds', async () => {
  const { queries } = new Database('sqlite::memory:');
  const before = Date.now();
  const { rows } = await sql<{ moment: number }>`SELECT ${sql.raw(dialectOf(sqlite).now)} AS moment`.execute(queries);
  const moment = Number(rows[0]?.moment);

  expect(moment).toBeGreaterThanOrEqual(before);
  expect(moment).toBeLessThanOrEqual(Date.now());
});

test('each database has its own clock', () => {
  expect(dialectOf(postgres).now).toBe('CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT)');
  expect(dialectOf(mysql).now).toBe("TIMESTAMPDIFF(MICROSECOND, '1970-01-01', UTC_TIMESTAMP(3)) DIV 1000");
});

test('a key that is taken changes nothing of its row, and never hides another error', () => {
  const kept = 'ON CONFLICT (name, unique_key) DO UPDATE SET unique_key = excluded.unique_key';

  expect([sqlite, postgres].map((driver) => dialectOf(driver).keepRow)).toEqual([kept, kept]);
  expect(dialectOf(mysql).keepRow).toBe('ON DUPLICATE KEY UPDATE unique_key = unique_key');
});

test('SQLite alone has no row to hold', () => {
  expect([sqlite, postgres, mysql].map((driver) => dialectOf(driver).holdsRows)).toEqual([false, true, true]);
});

test('a driver of the project that Orbel does not know has no jobs', () => {
  expect(() => dialectOf({ ...sqlite, name: 'other' })).toThrow('The driver other has no background jobs');
});
