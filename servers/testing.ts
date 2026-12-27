// The tests of a project on a real server, PostgreSQL or MySQL, that DATABASE_URL names.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { sql } from 'kysely';
import { z } from 'zod';

import { App, type Config, route } from '@orbel/framework';
import { Database } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { testClient } from '@orbel/framework/testing';

const Note = z.object({ id: z.int(), text: z.string() });
const drivers = [postgres, mysql];
const database = new Database(String(process.env['DATABASE_URL']), drivers);
const name = new URL(String(process.env['DATABASE_URL'])).pathname.slice(1);
const { id, time } = database.driver.columns;

function build(config: Config): App {
  const app = new App(config, drivers);

  return app.version(1, () => [
    route
      .post('/notes')
      .body(z.object({ text: z.string() }))
      .returns(Note)
      .handle(async ({ body }) => ({
        ...body,
        id: await app.database.insertedId(app.database.queries.insertInto('notes').values(body)),
      })),
  ]);
}

await sql`DROP DATABASE IF EXISTS ${sql.id(`${name}_test`)}`.execute(database.queries);
await sql`CREATE DATABASE ${sql.id(`${name}_test`)}`.execute(database.queries);
await database.close();

process.chdir(mkdtempSync(join(tmpdir(), 'orbel-')));
mkdirSync('database/migrations', { recursive: true });
writeFileSync('database/migrations/0001_notes.sql', `CREATE TABLE notes (id ${id}, text TEXT NOT NULL, at ${time})`);

await test('each client has a database without the rows of the one before', async () => {
  const first = await testClient(build, {}, 'servers/consumer');

  for (const expected of [1, 2]) {
    const answer = await first.post('/v1/notes', { text: 'a' });

    assert.deepEqual(await answer.json(), { data: { id: expected, text: 'a' } });
  }

  const second = await testClient(build, {}, 'servers/consumer');

  assert.deepEqual(await (await second.post('/v1/notes', { text: 'b' })).json(), { data: { id: 1, text: 'b' } });
});

await test('no other database than one of the tests is erased', async () => {
  const databaseUrl = String(process.env['DATABASE_URL']);

  await assert.rejects(testClient(build, { databaseUrl }, 'servers/consumer'), /whose name ends with _test/);
});

// The API of the last client is open.
process.exit();
