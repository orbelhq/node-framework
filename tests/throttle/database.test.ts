import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { sql } from 'kysely';

import { App } from '../../src/http/index.ts';
import { route } from '../../src/routing/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { DatabaseCounter } from '../../src/throttle/database.ts';
import { throttle } from '../../src/throttle/throttle.ts';

const until = Math.floor(Date.now() / 1000) + 60;

async function newApp(databaseUrl = 'sqlite::memory:'): Promise<App> {
  const app = new App(testConfig({ databaseUrl }));

  await sql`CREATE TABLE IF NOT EXISTS counters
    (id VARCHAR(64) PRIMARY KEY, hits BIGINT NOT NULL, expires_at BIGINT NOT NULL)`.execute(app.database.queries);

  return app;
}

test('a client has a count for each limit and each window', async () => {
  const { database } = await newApp();
  const [signIn, search] = [new DatabaseCounter(database, 'sign-in'), new DatabaseCounter(database, 'search')];

  expect([await signIn.hit('a', until), await signIn.hit('a', until), await signIn.hit('b', until)]).toEqual([1, 2, 1]);
  expect([await search.hit('a', until), await signIn.hit('a', until + 60)]).toEqual([1, 1]);
});

test('requests that come at once all count', async () => {
  const { database } = await newApp();
  const counter = new DatabaseCounter(database, 'sign-in');
  const counts = await Promise.all(Array.from({ length: 20 }, () => counter.hit('a', until)));

  expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
});

async function newInstance(url: string): Promise<App> {
  const app = await newApp(url);
  const limit = throttle({ requests: 20, seconds: 86_400, counter: new DatabaseCounter(app.database, 'all') });

  return app.use(limit).routes(() => [route.get('/seats').handle(() => undefined)]);
}

test('two instances share a limit, and its counts leave with their window', async () => {
  const url = `sqlite:${join(mkdtempSync(join(tmpdir(), 'orbel-')), 'shared.sqlite')}`;
  const instances = [await newInstance(url), await newInstance(url)] as const;
  const requests = Array.from({ length: 30 }, () => new Request('http://localhost/seats'));
  const answers = await Promise.all(instances.flatMap((app) => requests.map((request) => app.fetch(request))));

  expect([204, 429].map((status) => answers.filter((answer) => answer.status === status).length)).toEqual([20, 40]);

  const [{ database }, app] = instances;

  await sql`UPDATE counters SET expires_at = 0`.execute(database.queries);
  await app.prune();
  expect((await sql`SELECT id FROM counters`.execute(database.queries)).rows).toEqual([]);
});
