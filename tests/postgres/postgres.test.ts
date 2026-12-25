import { once } from 'node:events';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { DummyDriver, Kysely, sql } from 'kysely';
import { expect, test } from 'bun:test';
import type { PoolClient } from 'pg';

import { Database, type Queries } from '../../src/database/index.ts';
import { postgres } from '../../src/postgres/postgres.ts';

function open(address: string): Database {
  return new Database(`postgres://ada:secret@${address}/shop`, [postgres]);
}

test('a server that does not answer is an error, and closes well', async () => {
  const database = open('127.0.0.1:1');

  await expect(database.ping()).rejects.toThrow('DATABASE_URL does not answer: connect ECONNREFUSED');
  await expect(postgres.open('postgres://127.0.0.1:1/shop').runScript(database.queries, 'NOPE')).rejects.toThrow();
  await database.close();
});

test('an id is read as a large integer', () => {
  const { queries } = open('127.0.0.1:1');
  const id = 9_999_999_999;

  expect(queries.selectFrom('users').where('id', '=', postgres.toId(id)).selectAll().compile()).toMatchObject({
    sql: 'select * from "users" where "id" = cast($1 as bigint)',
    parameters: [id],
  });
  expect(postgres.toTime('2026-12-22T10:00:00.000Z')).toBe('2026-12-22T10:00:00.000Z');
});

test('a unique value and a foreign key are conflicts, and a missing value is a bug', () => {
  expect(['23505', '23503', '23502', undefined].map((code) => postgres.isConflict({ code }))).toEqual([
    true,
    true,
    false,
    false,
  ]);
});

/** A message of the protocol of PostgreSQL: a letter, a length and a content. */
function message(letter: string, ...content: readonly (string | number[])[]): Buffer {
  const body = Buffer.concat(content.map((part) => Buffer.from(part as string)));
  const length = Buffer.alloc(4);

  length.writeInt32BE(body.length + 4);

  return Buffer.concat([Buffer.from(letter), length, body]);
}

const ready = message('Z', 'I');
const signedIn = Buffer.concat([message('R', [0, 0, 0, 0]), ready]);
// One row of two columns: the date 2026-12-22 (type 1082), and the integer 7 (type 23).
const columnOf = (type: number[]): number[] => [
  ...[97, 0],
  ...[0, 0, 0, 0, 0, 0],
  ...type,
  ...[0, 4, 0, 0, 0, 0, 0, 0],
];
// The letter names the second column: the first one is `a`.
const rowWith = (letter: string): Buffer =>
  Buffer.concat([
    message('T', [0, 2], columnOf([0, 0, 4, 58]), columnOf([0, 0, 0, 23]).with(0, letter.charCodeAt(0))),
    message('D', [0, 2], [0, 0, 0, 10], '2026-12-22', [0, 0, 0, 1], '7'),
    message('C', 'SELECT 1\0'),
    ready,
  ]);
const answer = rowWith('b');
const twins = rowWith('a');

const refusal = Buffer.concat([message('E', 'SERROR\0', 'C25006\0', 'MThe server only reads.\0', '\0'), ready]);
const readOnly = Buffer.concat([
  message('T', [0, 1], 'access\0', columnOf([0, 0, 0, 25]).slice(2)),
  message('D', [0, 1], [0, 0, 0, 9], 'read_only'),
  message('C', 'SELECT 1\0'),
  ready,
]);

function answerTo(text: string): Buffer {
  if (text.includes('INSERT')) {
    return refusal;
  }

  if (text.includes('JOIN')) {
    return twins;
  }

  return text.includes('read_only') ? readOnly : answer;
}

// The first message signs in, without a letter: its length comes first.
function reply(asked: string[], socket: Socket, received: Buffer): void {
  const text = received.toString('latin1');

  asked.push(text);
  socket.write(received[0] === 0 ? signedIn : answerTo(text));
}

/** Answers each query with that row. */
function serve(sockets: Socket[], asked: string[], socket: Socket): void {
  sockets.push(socket);
  socket.on('data', reply.bind(undefined, asked, socket));
}

async function listen(sockets: Socket[], asked: string[] = []): Promise<string> {
  const server = createServer(serve.bind(undefined, sockets, asked)).listen(0, '127.0.0.1');

  await once(server, 'listening');

  return `127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

test('a date stays a text, and a connection that the server cuts while it waits is replaced', async () => {
  const sockets: Socket[] = [];
  const { queries } = open(await listen(sockets));
  const row = { a: '2026-12-22', b: 7 };

  expect(await queries.selectNoFrom([]).execute()).toEqual([row]);
  sockets[0]?.destroy();
  // The time that the pool needs to see it.
  await setTimeout(50);
  expect([await queries.selectNoFrom([]).execute(), sockets.length]).toEqual([[row], 2]);
});

test('a server that refuses to write is busy, and its connections are replaced', async () => {
  const sockets: Socket[] = [];
  const database = open(await listen(sockets));

  await sql`SELECT 1`.execute(database.queries);
  await setTimeout(5);

  const refused: unknown = await sql`INSERT`.execute(database.queries).catch((error: unknown) => error);

  expect([database.outageOf(refused), sockets.length]).toEqual(['busy', 1]);
  await database.ping();
  await database.ping();
  expect(sockets.length).toBe(2);
  await database.close();
});

test('a join on the connection of the transaction keeps the values of the columns that share a name', async () => {
  const sockets: Socket[] = [];
  const database = open(await listen(sockets));
  const { rows } = await database.transaction(() =>
    database.connection((client: PoolClient) =>
      client.query<unknown[]>({ text: 'SELECT * FROM books JOIN authors', rowMode: 'array' }),
    ),
  );

  expect([rows, sockets.length]).toEqual([[['2026-12-22', 7]], 1]);
  await database.close();
});

test('a write of an ORM that the server refuses is an outage, as that of a table is', async () => {
  const database = open(await listen([]));
  const write = (client: PoolClient): Promise<unknown> =>
    client.query('INSERT').catch((cause: unknown) => {
      throw new Error('Failed query', { cause });
    });
  const writing = database.transaction(() => database.connection(write));

  expect(database.outageOf(await writing.catch((error: unknown) => error))).toBe('busy');
  await database.close();
});

test('the connections to a replica only read', async () => {
  const asked: string[] = [];
  const readUrl = `postgres://${await listen([], asked)}/shop`;
  const database = new Database(readUrl, [postgres], { readUrl });

  await sql`SELECT 2`.execute(database.replica.queries);
  expect(asked[1]).toContain('SET default_transaction_read_only = on');
  expect(asked[2]).toContain('SELECT 2');
  await database.close();
});

test('a row is held until the transaction ends', async () => {
  const texts: string[] = [];
  const queries = new Kysely<Record<string, Record<string, unknown>>>({
    dialect: Object.assign(postgres.open('postgres://127.0.0.1:1/shop').dialect, {
      createDriver: () => new DummyDriver(),
    }),
    log: ({ query }) => {
      texts.push(query.sql);
    },
  });

  await postgres.lock(queries, 'users', 7);

  expect(texts).toEqual(['select "id" from "users" where "id" = cast($1 as bigint) for update']);
});

test('a server that is busy, or that broke the connection, is an outage', () => {
  const codes = ['ECONNREFUSED', '40P01', '57P01', '42703'];

  expect(codes.map((code) => postgres.outageOf({ code }))).toEqual(['busy', 'busy', 'lost', undefined]);
});

test('an error of pg without a code is known by its text', () => {
  const messages = [
    'timeout exceeded when trying to connect',
    'Connection terminated due to connection timeout',
    'Connection terminated unexpectedly',
    'Client has encountered a connection error and is not queryable',
    'another',
  ];
  const outages = messages.map((message) => postgres.outageOf(new Error(message)));

  expect(outages).toEqual(['busy', 'busy', 'lost', 'lost', undefined]);
});

const timeouts = { acquire: 1, query: 1 };

test('a server that stays silent is cut, and the session has its limits', async () => {
  const received: string[] = [];
  const server = createServer((socket) => {
    socket.once('data', (first: Buffer) => {
      received.push(first.toString('latin1').replaceAll('\0', ' '));
      socket.write(signedIn);
    });
  }).listen(0, '127.0.0.1');

  await once(server, 'listening');

  const { port } = server.address() as AddressInfo;
  const database = new Database(`postgres://ada@127.0.0.1:${String(port)}/shop`, [postgres], { timeouts });
  const failure: unknown = await sql`SELECT 1`.execute(database.queries).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 'ETIMEDOUT' });
  expect(received[0]).toContain('statement_timeout 1000 idle_in_transaction_session_timeout 1000');
  await database.close();
  server.close();
});

async function scriptsOf(run: (scripts: ReturnType<typeof postgres.open>, queries: Queries) => Promise<void>) {
  const texts: string[] = [];
  const { openForScripts = postgres.open } = postgres;
  const scripts = openForScripts('postgres://127.0.0.1:1/shop');
  const queries: Queries = new Kysely({
    dialect: Object.assign(scripts.dialect, { createDriver: () => new DummyDriver() }),
    log: ({ query }) => {
      texts.push(query.sql);
    },
  });

  await run(scripts, queries);

  return texts;
}

test('a migration does not wait long for a table', async () => {
  expect(await scriptsOf(({ runScript }, queries) => runScript(queries, 'SELECT 1'))).toEqual([
    "SET LOCAL lock_timeout = '5s';\nSELECT 1",
  ]);
});

const alone = '-- orbel:no-transaction\n';
const patient = [
  'CREATE INDEX CONCURRENTLY a ON t (n)',
  '-- why\r\n\n  create unique index\nconcurrently a ON t (n)',
  'DROP INDEX CONCURRENTLY a',
  'REINDEX TABLE CONCURRENTLY t',
];
const hasty = [
  'ALTER TABLE t ADD c INT',
  "ALTER TABLE t ADD c TEXT DEFAULT '\nCREATE INDEX CONCURRENTLY'",
  'ALTER TABLE p DETACH PARTITION p1 CONCURRENTLY',
  '/* /* */ CREATE INDEX CONCURRENTLY a ON t (n); */ ALTER TABLE t ADD c INT',
  'CREATE INDEX a ON t (n) -- CONCURRENTLY',
  'REINDEX (CONCURRENTLY false) TABLE t',
  'DROP INDEX "CONCURRENTLY"',
  '-- PostgreSQL ends a comment here\rALTER TABLE t ADD c INT;\nCREATE INDEX CONCURRENTLY a ON t (n)',
];

test('a migration outside a transaction waits without end only for the transactions before it', async () => {
  const limitOf = async (script: string): Promise<string | undefined> =>
    (await scriptsOf(async ({ runAlone }, queries) => runAlone?.(queries, alone + script)))[0];

  expect(await scriptsOf(async ({ runAlone }, queries) => runAlone?.(queries, 'VACUUM'))).toEqual([
    "SET lock_timeout = '5s'",
    'VACUUM',
  ]);
  expect(new Set(await Promise.all(patient.map(limitOf)))).toEqual(new Set(["SET lock_timeout = '0s'"]));
  expect(new Set(await Promise.all(hasty.map(limitOf)))).toEqual(new Set(["SET lock_timeout = '5s'"]));
});
