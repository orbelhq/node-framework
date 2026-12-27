import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'kysely';
import { expect, test } from 'bun:test';

import { Database } from '../../src/database/database.ts';
import type { Connection, DatabaseDriver } from '../../src/database/driver.ts';
import { ConflictError } from '../../src/database/errors.ts';
import { Loan } from '../../src/database/loan.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { RefusedError } from '../../src/domain/index.ts';

/** What stands for the connection of a package: it notes what it is asked. */
class Native {
  readonly asked: unknown[] = [];
  readonly label = 'native';

  query(statement: unknown): number {
    return this.asked.push(statement);
  }

  on(event: string): number {
    return this.asked.push(event);
  }

  release(): number {
    return this.asked.push('release');
  }

  promise(): this {
    return this;
  }
}

/** Opens a database whose pool gives this connection to each transaction, before another one. */
function lending(native: Native, changes: Partial<DatabaseDriver> = {}): Database {
  const loans = new AsyncLocalStorage<Loan>();
  const open = (): Connection => {
    const connection = sqlite.open('sqlite::memory:');
    const driver = connection.dialect.createDriver();
    const acquire = driver.acquireConnection.bind(driver);

    driver.acquireConnection = (options) => {
      loans.getStore()?.take(native);
      loans.getStore()?.take(new Native());

      return acquire(options);
    };

    return { ...connection, loans, dialect: { ...connection.dialect, createDriver: () => driver } };
  };

  return new Database('other://shop', [{ ...sqlite, schemes: ['other'], open, ...changes }]);
}

test('a transaction lends its own connection, and gives the result of the work', async () => {
  const native = new Native();
  const database = lending(native);
  const lent = await database.transaction(() =>
    database.connection((connection: Native) => Promise.resolve([connection.label, connection.query('SELECT 1')])),
  );

  expect([lent, native.asked]).toEqual([['native', 1], ['SELECT 1']]);
  await database.close();
});

test('a connection kept after its work is refused, in the transaction and after it', async () => {
  const native = new Native();
  const database = lending(native);
  const refusal = 'This connection went back to its transaction';
  const kept = await database.transaction(async () => {
    const both = await database.connection((connection: Native) =>
      Promise.resolve([connection, connection.promise()] as const),
    );

    expect(() => both[0].query('SELECT 1')).toThrow(refusal);

    return both;
  });

  expect(() => kept[0].query('SELECT 1')).toThrow(refusal);
  expect(() => kept[1].query('SELECT 1')).toThrow(refusal);
  expect(native.asked).toEqual([]);
  await database.close();
});

test('a work that outlasts the transaction loses the connection with it', async () => {
  const native = new Native();
  const database = lending(native);
  const ended = Promise.withResolvers<undefined>();
  const late = await database.transaction(() => {
    const asking = database.connection(async (connection: Native) => {
      await ended.promise;

      return connection.query('SELECT 1');
    });

    return Promise.resolve([asking]);
  });

  ended.resolve(undefined);
  await expect(late[0]).rejects.toThrow('This connection went back to its transaction');
  expect(native.asked).toEqual([]);
  await database.close();
});

test('the connection is asked for in a transaction that is open', async () => {
  const native = new Native();
  const database = lending(native);
  const ask = (): Promise<unknown> => database.connection((connection: Native) => Promise.resolve(connection.label));
  const ended = Promise.withResolvers<undefined>();
  const [late] = await database.transaction(() => Promise.resolve([ended.promise.then(ask)]));

  await expect(ask()).rejects.toThrow('No transaction is open');
  ended.resolve(undefined);
  await expect(late).rejects.toThrow('No transaction is open');
  await database.close();
});

test('SQLite lends no connection, in a transaction or not', async () => {
  const database = new Database('sqlite::memory:');
  const ask = (): Promise<unknown> => database.connection(() => Promise.resolve('lent'));

  await expect(ask()).rejects.toThrow('The driver of sqlite lends no connection');
  await expect(database.transaction(ask)).rejects.toThrow('The driver of sqlite lends no connection');
  await database.close();
});

/** What the connection is asked, when the work makes these calls on the one that it is lent. */
async function askedBy(work: (connection: Native) => unknown): Promise<readonly unknown[]> {
  const native = new Native();
  const database = lending(native);

  await database.transaction(async () => {
    await database.connection((connection: Native) => Promise.resolve(work(connection)));
    await database.connection((connection: Native) => Promise.resolve(work(connection)));
  });
  await database.close();

  return native.asked;
}

test('the transaction of an ORM is a savepoint, whose name no other one has', async () => {
  const asked = await askedBy((connection) => {
    connection.query('begin');
    connection.promise().query({ text: 'commit' });
  });

  expect(asked).toEqual([
    'SAVEPOINT orbel_1',
    { text: 'RELEASE SAVEPOINT orbel_1' },
    'SAVEPOINT orbel_2',
    { text: 'RELEASE SAVEPOINT orbel_2' },
  ]);
});

test('the lent connection neither ends nor gives back the transaction', async () => {
  const refused = 'Orbel starts and ends the transaction';
  const asked = await askedBy((connection) => {
    expect(() => connection.query('COMMIT')).toThrow(refused);
    expect(() => connection.release()).toThrow(refused);
    connection.on('end');
  });

  expect(asked).toEqual(['end', 'end']);
});

const refusalOf = (errcode: unknown): Error => Object.assign(new Error('The database refused.'), { errcode });
const wrapped = (cause: Error): Error => new Error('Failed query', { cause });

/** The error that a transaction ends with, when its work on the lent connection throws this one. */
function thrownBy(database: Database, error: Error): Promise<unknown> {
  const failing = database.transaction(() => database.connection(() => Promise.reject(error)));

  return failing.catch((thrown: unknown) => thrown);
}

test('a duplicate is a conflict, whether the ORM wraps its error or not', async () => {
  const database = lending(new Native());
  const duplicate = refusalOf(2067);

  for (const error of [duplicate, wrapped(duplicate), wrapped(wrapped(duplicate))]) {
    const thrown = await thrownBy(database, error);

    expect(thrown).toBeInstanceOf(ConflictError);
    expect((thrown as Error).cause).toBe(duplicate);
  }

  await database.close();
});

test('a database that does not answer is an outage, whether the ORM wraps its error or not', async () => {
  const database = lending(new Native());
  const outage = refusalOf('ECONNREFUSED');

  for (const error of [outage, wrapped(outage)]) {
    const thrown = await thrownBy(database, error);

    expect([thrown, database.outageOf(thrown), database.originOf(thrown)]).toEqual([outage, 'busy', 'primary']);
  }

  await database.close();
});

test('a write of an ORM that the server refuses as it only reads is an outage', async () => {
  const database = lending(new Native(), {
    access: `SELECT 'read_only' AS access`,
    isReadOnly: (error) => (error as { readonly errcode?: unknown }).errcode === 'READ_ONLY',
  });

  expect(database.outageOf(await thrownBy(database, wrapped(refusalOf('READ_ONLY'))))).toBe('busy');
  await database.close();
});

test('any other error stays as it is, and so does the refusal of a business rule', async () => {
  const database = lending(new Native());
  const errors = [wrapped(refusalOf(1)), new RefusedError('The seat is sold.', { cause: refusalOf(2067) })];

  for (const error of errors) {
    expect(await thrownBy(database, error)).toBe(error);
  }

  await database.close();
});

test('an error on the lent connection cancels what the transaction wrote', async () => {
  const database = lending(new Native());

  await sql`CREATE TABLE seats (id INTEGER)`.execute(database.queries);

  const selling = database.transaction(async () => {
    await sql`INSERT INTO seats VALUES (1)`.execute(database.queries);
    await database.connection(() => Promise.reject(new Error('stopped')));
  });

  await expect(selling).rejects.toThrow('stopped');
  expect((await sql`SELECT id FROM seats`.execute(database.queries)).rows).toEqual([]);
  await database.close();
});
