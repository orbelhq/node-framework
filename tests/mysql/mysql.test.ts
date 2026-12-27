import { once } from 'node:events';
import { type AddressInfo, createServer as listen } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { DummyDriver, Kysely, sql } from 'kysely';
import { expect, test } from 'bun:test';
import { type Connection, createServer, type PoolConnection } from 'mysql2';

import { Database } from '../../src/database/index.ts';
import { mysql } from '../../src/mysql/mysql.ts';

test('a server that does not answer is an error, and closes well', async () => {
  const database = new Database('mysql://ada:secret@127.0.0.1:1/shop', [mysql]);

  await expect(database.ping()).rejects.toThrow('ECONNREFUSED');
  await expect(database.migrate('none')).rejects.toThrow('ECONNREFUSED');
  await expect(mysql.open('mysql://127.0.0.1:1/shop').runScript(database.queries, 'NOPE')).rejects.toThrow();
  await database.close();
});

test('a time is written as a DATETIME in UTC, and an id as it is', () => {
  const { queries } = new Database('mysql://127.0.0.1:1/shop', [mysql]);

  expect(mysql.toTime('2026-12-22T10:00:00.000Z')).toBe('2026-12-22 10:00:00.000');
  expect(queries.selectFrom('users').where('id', '=', mysql.toId(7)).selectAll().compile().parameters).toEqual([7]);
});

test('an address that is no URL is refused, without its password', async () => {
  const url = 'mysql://ada:se/cret@127.0.0.1/shop';
  const open = (): unknown => new Database(url, [mysql]);
  const { openForScripts = mysql.open } = mysql;

  expect(open).toThrow('DATABASE_URL is not a URL: percent-encode the special characters of its password.');
  expect(() => openForScripts(url)).toThrow('DATABASE_URL is not a URL');
  expect(open).not.toThrow('cret');
  await expect(new Database('mysql://ada:se%2Fcret@127.0.0.1:1/shop', [mysql]).ping()).rejects.toThrow('ECONNREFUSED');
});

test('a unique value is a conflict, and a missing value is a bug', () => {
  expect([1062, 1048, undefined].map((errno) => mysql.isConflict({ errno }))).toEqual([true, false, false]);
});

async function freePort(): Promise<number> {
  const probe = listen().listen(0, '127.0.0.1');

  await once(probe, 'listening');

  const { port } = probe.address() as AddressInfo;

  probe.close();
  await once(probe, 'close');

  return port;
}

/** Says yes, in one packet: the next message of the client starts a new count of them. */
function accept(connection: Connection, asked: string[], query: string): void {
  asked.push(query);
  connection.sequenceId = 1;
  connection.writeOk({ affectedRows: 0 });
  connection.sequenceId = 0;
}

const accessColumn = {
  ...{ catalog: 'def', schema: '', table: '', orgTable: '', name: 'access', orgName: '' },
  ...{ characterSet: 224, columnLength: 40, columnType: 253, flags: 0, decimals: 0 },
};

/** Says no to the writes, and that it only reads, as a server that became a replica does. */
function acceptReads(connection: Connection, asked: string[], query: string): void {
  if (query !== 'INSERT' && query !== mysql.access) {
    accept(connection, asked, query);

    return;
  }

  connection.sequenceId = 1;

  if (query === 'INSERT') {
    connection.writeError({ message: 'The server runs with the --super-read-only option.', code: 1290 });
  } else {
    connection.writeTextResult([{ access: 'read_only' }], [accessColumn]);
  }

  connection.sequenceId = 0;
}

/** Lets anyone in, and accepts every statement. The server of mysql2 calls a `SET` a statement to prepare. */
function welcome(asked: string[], connection: Connection, answerQuery = accept): void {
  const letIn = (_user: unknown, answer: () => void): void => {
    answer();
    connection.sequenceId = 0;
  };

  connection.serverHandshake({
    protocolVersion: 10,
    serverVersion: '8.4',
    connectionId: 1,
    characterSet: 224,
    capabilityFlags: 0xfff7ff,
    authCallback: letIn,
  });
  connection.on('error', () => undefined);
  connection.on('stmt_prepare', accept.bind(undefined, connection, asked));
  connection.on('query', answerQuery.bind(undefined, connection, asked));
}

/** The address of a server that does this with each connection. */
async function serve(welcomed: (connection: Connection) => void): Promise<string> {
  const port = await freePort();
  const server = createServer(welcomed);

  // The types of mysql2 omit the host. Without it the server needs IPv6, that a container may not have.
  Reflect.apply(server.listen.bind(server), undefined, [port, '127.0.0.1']);

  return `mysql://ada:secret@127.0.0.1:${String(port)}/shop`;
}

test('each connection works in UTC, with the limits of its queries', async () => {
  const asked: string[] = [];
  const url = await serve(welcome.bind(undefined, asked));
  const database = new Database(url, [mysql], { timeouts: { acquire: 5, query: 7 } });

  await database.ping();
  expect(asked).toEqual([
    "SET time_zone = '+00:00', lock_wait_timeout = 7, innodb_lock_wait_timeout = 7" +
      ' /*!50708 , max_execution_time = 7000 */ /*M!100100 , max_statement_time = 7 */',
    String(mysql.access),
  ]);
  await database.close();
});

test('the connections to a replica only read', async () => {
  const asked: string[] = [];
  const url = await serve(welcome.bind(undefined, asked));
  const database = new Database(url, [mysql], { readUrl: url });

  await sql`SELECT 2`.execute(database.replica.queries);
  expect(asked.slice(1)).toEqual(['SET SESSION TRANSACTION READ ONLY', 'SELECT 2']);
  await database.close();
});

test('a server that refuses to write is busy, and its connections are replaced', async () => {
  const opened: Connection[] = [];
  const url = await serve((connection) => {
    opened.push(connection);
    welcome([], connection, acceptReads);
  });
  const database = new Database(url, [mysql]);

  await sql`SELECT 1`.execute(database.queries);
  await setTimeout(5);

  const refused: unknown = await sql`INSERT`.execute(database.queries).catch((error: unknown) => error);

  expect([database.outageOf(refused), opened.length]).toEqual(['busy', 1]);
  await database.ping();
  await database.ping();
  expect(opened.length).toBe(2);
  await database.close();
});

test('a request that waits too long is refused, and the late connection serves the next one', async () => {
  const asked: string[] = [];
  const url = await serve(welcome.bind(undefined, asked));
  const options = { maxConnections: 1, timeouts: { acquire: 1, query: 9 } };
  const database = new Database(url, [mysql], options);
  const free = Promise.withResolvers<undefined>();
  const holding = database.transaction(() => free.promise);
  const refused = await database.queries
    .selectNoFrom([])
    .execute()
    .catch((error: unknown) => mysql.outageOf(error));

  free.resolve(undefined);
  await holding;
  await database.ping();
  expect([refused, asked.at(-1)]).toEqual(['busy', mysql.access]);
  await database.close();
});

test('a row is held until the transaction ends', async () => {
  const texts: string[] = [];
  const queries = new Kysely<Record<string, Record<string, unknown>>>({
    dialect: Object.assign(mysql.open('mysql://127.0.0.1:1/shop').dialect, { createDriver: () => new DummyDriver() }),
    log: ({ query }) => {
      texts.push(query.sql);
    },
  });

  await mysql.lock(queries, 'users', 7);

  expect(texts).toEqual(['select `id` from `users` where `id` = ? for update']);
});

test('the row that a transaction holds is read as it is stored', () => {
  const { queries } = new Database('mysql://127.0.0.1:1/shop', [mysql]);
  const selection = queries.selectFrom('users').selectAll();

  expect(mysql.readLatest?.(selection).compile().sql).toBe('select * from `users` for update');
});

test('a server that is busy, or that broke the connection, is an outage', () => {
  const codes = ['ECONNREFUSED', 'ER_LOCK_DEADLOCK', 'PROTOCOL_CONNECTION_LOST', 'ER_BAD_FIELD_ERROR'];

  expect(codes.map((code) => mysql.outageOf({ code }))).toEqual(['busy', 'busy', 'lost', undefined]);
});

test('a write may be refused because the server only reads', () => {
  const codes = ['ER_OPTION_PREVENTS_STATEMENT', 'ER_READ_ONLY_MODE', 'ER_BAD_FIELD_ERROR'];

  expect(codes.map((code) => mysql.isReadOnly?.({ code }))).toEqual([true, true, false]);
});

test('an insertion changes the row that has its id, or leaves it alone', () => {
  const database = new Database('mysql://127.0.0.1:1/shop', [mysql]);
  const insertion = database.queries.insertInto('sessions').values({ id: 'a' });
  const texts = [{ content: 'b' }, {}].map((update) => database.upsert(insertion, update).compile().sql);

  expect(texts).toEqual([
    'insert into `sessions` (`id`) values (?) on duplicate key update `id` = `id`, `content` = ?',
    'insert into `sessions` (`id`) values (?) on duplicate key update `id` = `id`',
  ]);
});

test('a slow query of MariaDB and a connection that broke have no code', () => {
  const closed = new Error("Can't add new command when connection is in closed state");
  const failures = [{ errno: 1969 }, { fatal: true }, closed, { errno: 1054 }];

  expect(failures.map((failure) => mysql.outageOf(failure))).toEqual(['busy', 'lost', 'lost', undefined]);
});

test('a savepoint that a deadlock took with it is an outage, and a function that is missing a bug', () => {
  const code = 'ER_SP_DOES_NOT_EXIST';
  const messages = ['SAVEPOINT orbel_1 does not exist', 'FUNCTION shop.total does not exist', undefined];

  expect(messages.map((message) => mysql.outageOf({ code, message }))).toEqual(['busy', undefined, undefined]);
});

test('a transaction lends its connection of mysql2, with promises too, until its end', async () => {
  const asked: string[] = [];
  const url = await serve(welcome.bind(undefined, asked));
  const database = new Database(url, [mysql], { maxConnections: 1 });
  const kept = await database.transaction(() =>
    database.connection(async (connection: PoolConnection) => {
      const client = connection.promise();

      await client.query('SELECT 2');

      return client;
    }),
  );

  expect(asked).toContain('SELECT 2');
  expect(() => kept.query('SELECT 3')).toThrow('This connection went back to its transaction');
  await database.close();
});
