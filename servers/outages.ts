// What a slow, a full, a frozen or a cut server does to the queries, on the one that DATABASE_URL names: each of them
// is an outage that ends in time, and the process goes on.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { after, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { Kysely, sql } from 'kysely';

import { Database, type Queries } from '@orbel/framework/database';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';

const address = new URL(String(process.env['DATABASE_URL']));
const isMysql = address.protocol === 'mysql:';
const options = { maxConnections: 2, timeouts: { acquire: 1, query: 1 } };
const sleep = sql.raw(isMysql ? 'SELECT SLEEP(3) FROM (SELECT 1) AS one' : 'SELECT pg_sleep(3)');
// MySQL gives back a SLEEP that it interrupts, without an error. PostgreSQL would first compile the long one, for a
// second or more that nothing interrupts.
const slow = isMysql
  ? sql.raw(
      'SELECT COUNT(*) FROM information_schema.columns a, information_schema.columns b, information_schema.columns c',
    )
  : sleep;
const connectionId = sql.raw<{ id: number }>(
  isMysql ? 'SELECT CONNECTION_ID() AS id' : 'SELECT pg_backend_pid() AS id',
);

const admin = new Database(address.href, [postgres, mysql]);
const { driver } = admin;

/** What stands between the API and its database: it stops carrying anything, as a frozen server or network does. */
class Wire {
  readonly #ends: Socket[] = [];
  readonly #server = createServer((client) => {
    const server = connect(Number(address.port), address.hostname);

    [client, server].forEach((end) => end.on('error', () => undefined));
    this.#ends.push(client, server);
    client.pipe(server).pipe(client);
  });

  async open(): Promise<Database> {
    this.#server.listen(0, '127.0.0.1');
    await once(this.#server, 'listening');

    const url = new URL(address);

    url.host = `127.0.0.1:${String((this.#server.address() as AddressInfo).port)}`;

    return new Database(url.href, [postgres, mysql], options);
  }

  freeze(): void {
    this.#ends.forEach((end) => end.unpipe());
  }

  close(): void {
    this.#ends.forEach((end) => end.destroy());
    this.#server.close();
  }
}

/** Checks which outage ends a work, and that it ends before this many seconds. */
async function assertOutage(work: Promise<unknown>, expected: string, before: number): Promise<void> {
  const start = performance.now();
  const outage = await work.then(
    () => 'none',
    (error: unknown) => driver.outageOf(error),
  );

  const seconds = (performance.now() - start) / 1000;

  assert.equal(outage, expected);
  assert.ok(seconds < before, `It took ${String(seconds)} seconds.`);
}

await test('a connection cut between two queries of a transaction is an outage of its request alone', async () => {
  const database = new Database(address.href, [postgres, mysql], options);
  const cut = database.transaction(async () => {
    const { rows } = await connectionId.execute(database.queries);

    await sql
      .raw(`${isMysql ? 'KILL ' : 'SELECT pg_terminate_backend('}${String(rows[0]?.id)}${isMysql ? '' : ')'}`)
      .execute(admin.queries);
    await setTimeout(100);
    await sql`SELECT 1`.execute(database.queries);
  });

  await assertOutage(cut, 'lost', 1);
  await database.ping();
  await database.close();
});

await test('a query that is too slow is stopped, and its connection serves again', async () => {
  const database = new Database(address.href, [postgres, mysql], { ...options, maxConnections: 1 });
  const [before] = (await connectionId.execute(database.queries)).rows;

  await assertOutage(slow.execute(database.queries), 'busy', 2.5);
  assert.deepEqual((await connectionId.execute(database.queries)).rows, [before]);
  await database.close();
});

await test('a request does not wait for a connection without end, and one that comes late goes back', async () => {
  const database = new Database(address.href, [postgres, mysql], {
    timeouts: { acquire: 1, query: 9 },
    maxConnections: 1,
  });
  const held = sleep.execute(database.queries);

  await setTimeout(100);
  await assertOutage(sql`SELECT 1`.execute(database.queries), 'busy', 2.5);
  await held;
  await database.ping();
  await database.ping();
  await database.close();
});

await test('a server that is frozen is an outage, and the next connection serves', async () => {
  const wire = new Wire();
  const database = await wire.open();

  await database.ping();
  wire.freeze();
  await assertOutage(sql`SELECT 1`.execute(database.queries), 'lost', 5);
  await database.ping();
  await database.close();
  wire.close();
});

const makeSeats = sql`CREATE TABLE IF NOT EXISTS seats (id INTEGER)`;

/** Which outage the error of a work is, once the server said whether it only reads. */
function outageOf(database: Database, work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => 'none',
    (error: unknown) => database.outageOf(error),
  );
}

/** Has one of the two connections of a database only read, as if it led to a server that became a replica. */
async function demoteOne({ queries }: Database): Promise<void> {
  const hold = (statement: string): Promise<void> =>
    queries.connection().execute(async (connection) => {
      await sql.raw(statement).execute(connection);
      await setTimeout(100);
    });

  await Promise.all([hold('SET default_transaction_read_only = on'), hold('SELECT 1')]);
}

async function writeOnReplica(): Promise<void> {
  const database = new Database(address.href, [postgres], options);
  const { queries } = database;
  const write = (): Promise<unknown> => outageOf(database, makeSeats.execute(queries));

  await sql`DROP TABLE IF EXISTS seats`.execute(queries);

  const mistake = queries.transaction().setAccessMode('read only').execute(makeSeats.execute.bind(makeSeats));

  assert.equal(await outageOf(database, mistake), undefined);
  await demoteOne(database);
  assert.deepEqual((await Promise.all([write(), write()])).sort(), ['busy', 'none']);
  assert.deepEqual(await Promise.all([write(), write(), write()]), ['none', 'none', 'none']);
  await database.close();
}

const works: Readonly<Record<string, (queries: Queries) => Promise<unknown>>> = {
  'with a signal': (queries) => queries.deleteFrom('seats').execute({ signal: AbortSignal.timeout(9000) }),
  'in a transaction': (queries) => queries.transaction().execute(makeSeats.execute.bind(makeSeats)),
  'in a transaction ended by hand': async (queries) => {
    const transaction = await queries.startTransaction().execute();

    try {
      await makeSeats.execute(transaction);
    } finally {
      await transaction.rollback().execute();
    }
  },
};

async function writeEachWay(): Promise<void> {
  await makeSeats.execute(admin.queries);

  for (const [way, work] of Object.entries(works)) {
    const database = new Database(address.href, [postgres], { ...options, maxConnections: 1 });

    await sql`SET default_transaction_read_only = on`.execute(database.queries);
    assert.equal(await outageOf(database, work(database.queries)), 'busy', way);
    await database.close();
  }
}

// MySQL has no such session, only a whole server that does: `tests/mysql` answers in its place.
if (!isMysql) {
  await test('a write that the server refuses is an outage, and the next one has a new connection', writeOnReplica);
  await test('a write that the server refuses is an outage, whichever way it runs', writeEachWay);
}

const scripts = driver.openForScripts?.(address.href) ?? driver.open(address.href);
const migrations: Queries = new Kysely({ dialect: scripts.dialect });

function widenSeats(): Promise<void> {
  return migrations
    .transaction()
    .execute((transaction) => scripts.runScript(transaction, 'ALTER TABLE seats ADD side INTEGER;'));
}

// A transaction that reads the table keeps it from changing until its end.
async function readSeats(seconds = 0): Promise<void> {
  await admin.transaction(async () => {
    await admin.queries.selectFrom('seats').selectAll().execute();
    await setTimeout(seconds * 1000);
  });
}

await test('a migration that waits for a table gives up, and lets the queries behind it go', async () => {
  await sql`DROP TABLE IF EXISTS seats`.execute(admin.queries);
  await sql`CREATE TABLE seats (id INTEGER)`.execute(admin.queries);

  const holding = readSeats(9);

  await setTimeout(200);

  const migrating = assertOutage(widenSeats(), 'busy', 7);

  await setTimeout(200);
  await assertOutage(readSeats(), 'none', 7);
  await migrating;
  await holding;
  await widenSeats();
});

after(async () => {
  await sql`DROP TABLE IF EXISTS seats`.execute(admin.queries);
  await migrations.destroy();
  await admin.close();
});
