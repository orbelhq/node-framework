import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'bun:test';
import { sql } from 'kysely';

import { Database, type DatabaseDriver, writeMigration } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import type { Attempt } from '../../src/idempotency/attempt.ts';
import { createConfig } from '../../src/config/index.ts';
import { Log } from '../../src/log/index.ts';
import type { Problem } from '../../src/problem/index.ts';
import { IdempotencyKeys } from '../../src/idempotency/keys.ts';
import { route } from '../../src/routing/index.ts';
import { keysTable } from '../../src/idempotency/table.ts';
import { readLine } from '../log/lines.ts';

let database = new Database('sqlite::memory:');
const lines: string[] = [];
const logger = new Log(createConfig({ writeLog: (line) => lines.push(line) }));
let keys = new IdempotencyKeys(database, 60, logger);

async function createTables(created: Database): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));

  writeMigration(folder, 'create_idempotency_keys', keysTable(sqlite));
  await created.migrate(folder);
  await sql`CREATE TABLE orders (id INTEGER PRIMARY KEY)`.execute(created.queries);
}

beforeEach(async () => {
  database = new Database('sqlite::memory:');
  keys = new IdempotencyKeys(database, 60, logger);
  lines.length = 0;
  await createTables(database);
});

function attempt(owner: string, fingerprint = 'f'): Attempt {
  return { id: 'k', fingerprint, owner };
}

// Writes an order, then answers with this status.
function ordering(status: number): () => Promise<Response> {
  return async () => {
    await sql`INSERT INTO orders DEFAULT VALUES`.execute(database.queries);

    return new Response('ordered', { status });
  };
}

async function count(table: string): Promise<number> {
  const { rows } = await sql<{ n: number }>`SELECT count(*) AS n FROM ${sql.table(table)}`.execute(database.queries);

  return Number(rows[0]?.n);
}

test('the work of a key runs once, and its answer is given again', async () => {
  for (const owner of ['a', 'b']) {
    const answer = await keys.answer(attempt(owner), ordering(201));

    expect([answer.status, await answer.text()]).toEqual([201, 'ordered']);
    expect(answer.headers.get('Idempotent-Replayed')).toBe(owner === 'a' ? null : 'true');
  }

  expect(await count('orders')).toBe(1);
  await expect(keys.answer(attempt('c', 'g'), ordering(201))).rejects.toMatchObject({ status: 422 });
});

test('an error of the server writes nothing, and the key serves again', async () => {
  expect((await keys.answer(attempt('a'), ordering(500))).status).toBe(500);
  expect([await count('orders'), await count('idempotency_keys')]).toEqual([0, 0]);

  const failing = keys.answer(attempt('b'), async () => {
    await ordering(201)();
    throw new Error('stopped');
  });

  await expect(failing).rejects.toThrow('stopped');
  expect([await count('orders'), await count('idempotency_keys')]).toEqual([0, 0]);
  expect((await keys.answer(attempt('c'), ordering(201))).status).toBe(201);
});

test('a key is taken while its request runs, until the end of its lease', async () => {
  const claim = (expires: number) =>
    sql`INSERT INTO idempotency_keys VALUES ('k', 'f', 'other', '', ${expires})`.execute(database.queries);
  const now = Math.floor(Date.now() / 1000);

  await claim(now + 60);

  const refusal = await keys.answer(attempt('a'), ordering(201)).catch((error: unknown) => error as Problem);

  expect(refusal).toMatchObject({ status: 409 });
  // What is left of the lease, a second later at most.
  expect(['59', '60']).toContain(String((refusal as Problem).headers['Retry-After']));
  await sql`UPDATE idempotency_keys SET expires_at = ${now}`.execute(database.queries);
  expect((await keys.answer(attempt('a'), ordering(201))).status).toBe(201);
});

test.each([
  ['before the transaction', 'AFTER INSERT ON idempotency_keys BEGIN UPDATE idempotency_keys SET expires_at = 0; END'],
  ['to another attempt', 'BEFORE UPDATE ON idempotency_keys BEGIN SELECT RAISE(IGNORE); END'],
])('a key lost %s is refused, and its work does not run', async (_case, body) => {
  await sql.raw(`CREATE TRIGGER lost ${body}`).execute(database.queries);
  await expect(keys.answer(attempt('a'), ordering(201))).rejects.toMatchObject({ status: 409 });
  expect(await count('orders')).toBe(0);
});

test('a key that cannot be given back is a line of the log, and hides no error of its request', async () => {
  await sql`CREATE TRIGGER kept BEFORE DELETE ON idempotency_keys BEGIN SELECT RAISE(ABORT, 'full'); END`.execute(
    database.queries,
  );

  await expect(keys.answer(attempt('a'), () => Promise.reject(new Error('stopped')))).rejects.toThrow('stopped');
  expect(await count('idempotency_keys')).toBe(1);
  expect(lines).toHaveLength(1);
  expect(readLine(lines[0])).toMatchObject({ level: 'warning', error: { code: 'ERR_SQLITE_ERROR' } });
});

test('the driver says how the row of another attempt is left alone', async () => {
  const like: DatabaseDriver = {
    ...sqlite,
    upsert: (insertion) => insertion.onDuplicateKeyUpdate({ id: 'a' }),
    schemes: ['like'],
    open: () => sqlite.open('sqlite:'),
  };
  const liked = new Database('like:', [like]);

  await createTables(liked);

  const taking = new IdempotencyKeys(liked, 60, logger).answer(attempt('a'), ordering(201));

  // The server of `bun run servers` runs it: SQLite only shows that it is another statement.
  await expect(taking).rejects.toThrow('near "duplicate": syntax error');
});

test('the expired keys leave alone', async () => {
  const past = new IdempotencyKeys(database, -1, logger);

  await past.answer(attempt('a'), ordering(201));
  await keys.answer({ ...attempt('b'), id: 'live' }, ordering(201));
  await keys.deleteExpired([route.get('/orders').handle(() => undefined)]);
  expect(await count('idempotency_keys')).toBe(2);
  await keys.deleteExpired([
    route
      .post('/orders')
      .idempotent()
      .handle(() => undefined),
  ]);
  expect(await count('idempotency_keys')).toBe(1);
});

test('a table of keys that is missing says how to create it', async () => {
  const create = route
    .post('/orders')
    .idempotent()
    .handle(() => undefined);

  await expect(keys.check([create])).resolves.toBeUndefined();
  await sql`DROP TABLE idempotency_keys`.execute(database.queries);
  await expect(keys.check([create])).rejects.toThrow(
    'POST /orders is idempotent and needs the table idempotency_keys: npx orbel make migration idempotency',
  );
});
