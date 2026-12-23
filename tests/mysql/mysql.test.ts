import { once } from 'node:events';
import { type AddressInfo, createServer as listen } from 'node:net';
import { DummyDriver, Kysely } from 'kysely';
import { expect, test } from 'bun:test';
import { type Connection, createServer } from 'mysql2';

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

/** Lets anyone in, and accepts every statement. The server of mysql2 calls a `SET` a statement to prepare. */
function welcome(asked: string[], connection: Connection): void {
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
  connection.on('query', accept.bind(undefined, connection, asked));
}

test('each connection works in UTC', async () => {
  const asked: string[] = [];
  const port = await freePort();

  const server = createServer(welcome.bind(undefined, asked));

  // The types of mysql2 omit the host. Without it the server needs IPv6, that a container may not have.
  Reflect.apply(server.listen.bind(server), undefined, [port, '127.0.0.1']);

  const database = new Database(`mysql://ada:secret@127.0.0.1:${String(port)}/shop`, [mysql]);

  await database.ping();
  expect(asked).toEqual(["SET time_zone = '+00:00'", 'SELECT 1']);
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

test('a server that is busy, or that broke the connection, is an outage', () => {
  const codes = ['ECONNREFUSED', 'ER_LOCK_DEADLOCK', 'PROTOCOL_CONNECTION_LOST', 'ER_BAD_FIELD_ERROR'];

  expect(codes.map((code) => mysql.outageOf({ code }))).toEqual(['busy', 'busy', 'lost', undefined]);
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
