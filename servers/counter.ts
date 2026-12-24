// The counts of a limit that several instances share, and what the log tells of a refused query, on the server that
// DATABASE_URL names.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { inspect } from 'node:util';

import { type RawBuilder, sql } from 'kysely';

import { App, DatabaseCounter, type LogFields, Logger, throttle } from '@orbel/framework';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { testConfig } from '@orbel/framework/testing';

const records: string[] = [];
const say = (message: string, fields?: LogFields): void => {
  records.push(inspect([message, fields], { depth: 9, showHidden: true }));
};
const write = new Logger('debug', (line) => records.push(line));
const config = testConfig({
  databaseUrl: String(process.env['DATABASE_URL']),
  logger: { debug: say, info: say, warn: say, error: say },
});
const app = new App(config, [postgres, mysql]);
const other = new App({ ...config, logger: write }, [postgres, mysql]);
const { queries } = app.database;
const until = Math.floor(Date.now() / 1000) + 60;

before(async () => {
  await sql`DROP TABLE IF EXISTS counters`.execute(queries);
  await sql`CREATE TABLE counters
    (id VARCHAR(64) PRIMARY KEY, hits BIGINT NOT NULL, expires_at BIGINT NOT NULL)`.execute(queries);
});

await test('the requests that reach two instances at once all count', async () => {
  const counters = [app, other].map(({ database }) => new DatabaseCounter(database, 'sign-in'));
  const hits = Array.from({ length: 25 }, () => counters.map((counter) => counter.hit('a', until)));
  const counts = await Promise.all(hits.flat());

  assert.deepEqual(
    counts.sort((a, b) => a - b),
    Array.from({ length: 50 }, (_, index) => index + 1),
  );
});

await test('new clients that come at once do not hold each other', async () => {
  const counter = new DatabaseCounter(app.database, 'sign-in');
  const counts = await Promise.all(Array.from({ length: 200 }, (_, client) => counter.hit(String(client), until)));

  assert.deepEqual([...new Set(counts)], [1]);
});

await test('a limit whose table is missing refuses its requests', async () => {
  await sql`DROP TABLE counters`.execute(queries);
  app.use(throttle({ requests: 5, seconds: 60, counter: new DatabaseCounter(app.database, 'sign-in') }));
  assert.equal((await app.fetch(new Request('http://localhost/v1/users'))).status, 503);
});

const duplicate = sql`INSERT INTO people (email, age) VALUES ('ada@example.com', 1), ('ada@example.com', 2)`;
const wrongType = sql`INSERT INTO people (email, age) VALUES ('a', 'ada@example.com')`;

/** What both loggers write of the errors of these queries. */
async function logOf(refused: readonly RawBuilder<unknown>[]): Promise<string> {
  records.length = 0;

  for (const query of refused) {
    const error: unknown = await query.execute(queries).catch((cause: unknown) => new Error('No row.', { cause }));

    app.config.logger.error('refused', { error });
    other.config.logger.error('refused', { error });
  }

  assert.equal(records.length, 2 * refused.length);

  return records.join('');
}

await test('the log never holds the value that the server refused', async () => {
  await sql`DROP TABLE IF EXISTS people`.execute(queries);
  await sql`CREATE TABLE people (email VARCHAR(80) UNIQUE, age INTEGER)`.execute(queries);

  const log = await logOf([duplicate, wrongType]);

  assert.match(log, /23505|1062/);
  assert.match(log, /servers\/counter\.ts/);
  assert.doesNotMatch(log, /ada@example/);
  await sql`DROP TABLE people`.execute(queries);
});

await Promise.all([app.close(), other.close()]);
