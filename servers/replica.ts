// A replica on a real server, PostgreSQL or MySQL, that DATABASE_URL names: the same server stands for it here.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { sql } from 'kysely';
import { z } from 'zod';

import { App, route } from '@orbel/framework';
import { found } from '@orbel/framework/data';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';
import { testConfig } from '@orbel/framework/testing';

const url = String(process.env['DATABASE_URL']);
const stopped = new URL(url);

stopped.port = '1';

async function reportOf({ database: { replica } }: App, id: number): Promise<{ readonly id: number }> {
  const reports = replica.queries.$extendTables<{ reports: { readonly id: number } }>().selectFrom('reports');

  return found(await reports.selectAll().where('id', '=', id).executeTakeFirst());
}

function open(databaseReadUrl: string, lines: string[] = []): App {
  const writeLog = (line: string): number => lines.push(line);
  const app = new App(testConfig({ databaseUrl: url, databaseReadUrl, writeLog }), [postgres, mysql]);

  app.version(1, () => [
    route
      .get('/reports/{id:int}')
      .returns(z.object({ id: z.int() }))
      .handle(({ params }) => reportOf(app, params.id)),
  ]);

  return app;
}

const app = open(url);
const { database } = app;
const write = sql`INSERT INTO reports (id) VALUES (2)`;

async function statusesOf(asked: App): Promise<readonly number[]> {
  const paths = ['/v1/reports/1', '/ready'];
  const answers = await Promise.all(paths.map((path) => asked.fetch(new Request(`http://localhost${path}`))));

  return answers.map(({ status }) => status);
}

before(async () => {
  await sql`DROP TABLE IF EXISTS reports`.execute(database.queries);
  await sql`CREATE TABLE reports (id INTEGER PRIMARY KEY)`.execute(database.queries);
  await sql`INSERT INTO reports (id) VALUES (1)`.execute(database.queries);
});

await test('a route reads the replica, whose server refuses a write', async () => {
  assert.deepEqual(await statusesOf(app), [200, 200]);
  await assert.rejects(write.execute(database.replica.queries), /read.only/i);
  await write.execute(database.queries);
});

await test('a database that takes writes adds nothing to `/ready`', async () => {
  const answer = await app.fetch(new Request('http://localhost/ready'));

  assert.deepEqual([await answer.json(), app.database.access], [{ data: { status: 'ok' } }, 'read_write']);
});

await test('a transaction reads what it stored', async () => {
  const read = await database.transaction(async () => {
    await sql`INSERT INTO reports (id) VALUES (3)`.execute(database.queries);

    return sql`SELECT id FROM reports WHERE id = 3`.execute(database.replica.queries);
  });

  assert.equal(read.rows.length, 1);
});

await test('a replica that is down stops only the routes that read it', async () => {
  const lines: string[] = [];
  const cut = open(stopped.href, lines);

  assert.deepEqual(await statusesOf(cut), [503, 200]);
  assert.match(lines.join(''), /"message":"outage".*"database":"replica"/);
  await cut.close();
});

after(async () => {
  await sql`DROP TABLE reports`.execute(database.queries);
  await app.close();
});
