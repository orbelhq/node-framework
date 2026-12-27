import { type Driver, sql } from 'kysely';
import { expect, test } from 'bun:test';

import { type Connection, Database, type DatabaseDriver, type Queries } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { NotFoundError, RefusedError } from '../../src/domain/index.ts';
import { ConflictError, MissingRowError, TakenError } from '../../src/data/index.ts';
import { BrokenRule, Problem } from '../../src/problem/index.ts';
import { invalid } from '../../src/http/failure.ts';
import { type Line, readLine } from '../log/lines.ts';
import { failuresOf } from './failures.ts';

const request = new Request('http://localhost/v1/users?token=secret');
const memory = new Database('sqlite::memory:');
const exchange = { request, url: new URL(request.url), id: 'abc', address: '127.0.0.1' };

interface Told {
  readonly body: unknown;
  readonly response: Response;
  readonly lines: readonly string[];
}

/** What the client and the log read of an error, during a request. */
async function answer(error: unknown, { debug = false, database = memory } = {}): Promise<Told> {
  const lines: string[] = [];
  const response = failuresOf(lines, { debug }, database).answer(exchange, error);

  return { body: await response.clone().json(), response, lines };
}

test('an invalid input names each field', () => {
  expect(invalid({ name: ['The name field is required.'] }).document()).toMatchObject({
    status: 422,
    errors: { name: ['The name field is required.'] },
  });
});

const refusals: readonly (readonly [Error, object])[] = [
  [new Problem(409, 'Paid.'), { status: 409, detail: 'Paid.' }],
  [new MissingRowError('users', 4), { status: 404, detail: 'Nothing in users has the id 4.' }],
  [new TakenError('email'), { status: 422, errors: { email: ['The email field is already taken.'] } }],
  [new RefusedError('Already paid.'), { status: 409, detail: 'Already paid.' }],
  [new NotFoundError('No such seat.'), { status: 404, detail: 'No such seat.' }],
  [new ConflictError(new Error('users_email_key')), { status: 409 }],
];

test.each(refusals)('an error for the client is answered and not logged: %p', async (error, document) => {
  const { body, lines } = await answer(error);

  expect(body).toMatchObject(document);
  expect(lines).toEqual([]);
});

const duplicate = Object.assign(new Error('UNIQUE constraint failed: users.email'), { errcode: 2067 });

test.each([duplicate, new Error('Failed query', { cause: duplicate })])(
  'a duplicate that the project did not expect is a conflict, wrapped or not: %p',
  async (error) => {
    const { body, lines } = await answer(error);

    expect(body).toMatchObject({ status: 409, detail: new ConflictError(duplicate).message });
    expect(lines).toEqual([]);
  },
);

test('an internal error is logged, and hidden from the client', async () => {
  const { body, lines } = await answer(new Error('password of the database'));

  expect(body).toEqual({
    type: 'about:blank',
    title: 'Internal Server Error',
    status: 500,
    instance: 'urn:orbel:request:abc',
  });
  expect(readLine(lines[0])).toMatchObject({ level: 'error', message: 'internal error', error: { type: 'Error' } });
  expect(lines.join('')).not.toContain('password');
});

test('debug shows the message of an internal error', async () => {
  expect([
    (await answer(new Error('no'), { debug: true })).body,
    (await answer('text', { debug: true })).body,
  ]).toMatchObject([
    { status: 500, detail: 'no' },
    { status: 500, detail: 'text' },
  ]);
});

test('the cause of a 503 is logged, and its detail is answered', async () => {
  const { body, lines } = await answer(new Problem(503, 'Later.', { cause: new RangeError('queue down') }));

  expect(body).toMatchObject({ status: 503, detail: 'Later.' });
  expect(readLine(lines[0])).toMatchObject({ message: 'outage', error: { type: 'RangeError' } });
});

const open = (): Connection => sqlite.open('sqlite::memory:');
const inMemory = { ...sqlite, schemes: ['server'], open, openReplica: open };

test.each([
  ['busy', '1', 'The API is busy. Try again in a moment.'],
  ['lost', null, 'The API lost its connection to the data. Read what is stored before you send a change again.'],
] as const)('a database that is %s is a 503', async (outage, retryAfter, detail) => {
  const database = new Database('server://main', [{ ...inMemory, outageOf: () => outage }]);
  const { body, response, lines } = await answer(new Error('server is gone'), { database });

  expect(body).toMatchObject({ status: 503, detail });
  expect(response.headers.get('Retry-After')).toBe(retryAfter);
  expect(readLine(lines[0])).toMatchObject({ message: 'outage', origin: 'unknown', fields: null });
});

// What the log says of a query that fails on these queries of a database, when each failure is an outage.
async function loggedOf(driver: DatabaseDriver, queriesOf: (database: Database) => Queries): Promise<Line> {
  const database = new Database('server://main', [{ ...driver, outageOf: () => 'busy' }], {
    readUrl: 'server://replica',
  });
  const error: unknown = await sql`NOPE`.execute(queriesOf(database)).catch((failure: unknown) => failure);

  return readLine((await answer(error, { database })).lines[0]);
}

const unreachable = (): Connection => {
  const { dialect, ...connection } = open();
  const createDriver = (): Driver =>
    Object.assign(dialect.createDriver(), { acquireConnection: () => Promise.reject(new Error('refused')) });

  return { ...connection, dialect: { ...dialect, createDriver } };
};

test.each([
  ['answers with an error', inMemory],
  ['cannot be reached', { ...inMemory, open: unreachable, openReplica: unreachable }],
])('the log says whether the database that %s is the replica', async (_, driver) => {
  const primary = await loggedOf(driver, ({ queries }) => queries);
  const replica = await loggedOf(driver, (database) => database.replica.queries);

  expect(primary).toMatchObject({ message: 'outage', fields: { database: 'primary' } });
  expect(replica).toMatchObject({ message: 'outage', fields: { database: 'replica' } });
});

test('a 405 that names no method is a fault of the code', async () => {
  const { body, lines } = await answer(new Problem(405, 'No.'), { debug: true });

  expect(body).toMatchObject({ status: 500, detail: expect.stringContaining('A 405 names the methods') as string });
  expect(readLine(lines[0])).toMatchObject({ origin: 'product', error: { type: 'BrokenRule' } });
  expect((await answer(new Problem(405, 'No.', { headers: { allow: 'GET' } }))).body).toMatchObject({ status: 405 });
});

test('a failure after the client left is a line for debug, unless the code is wrong', () => {
  const lines: string[] = [];
  const failures = failuresOf(lines, { logLevel: 'debug' });
  const left = { ...exchange, request: new Request(request.url, { signal: AbortSignal.abort() }) };
  const statuses = [new Error('aborted'), new TypeError('no such method'), new ReferenceError('no such name')].map(
    (error) => failures.answer(left, error).status,
  );

  expect(statuses).toEqual([499, 500, 500]);
  expect(lines.map((line) => (JSON.parse(line) as { level: string }).level)).toEqual(['debug', 'error', 'error']);
  expect(JSON.parse(String(lines[0]))).toMatchObject({ message: 'request cancelled', origin: null });
});

test('an error says whether it left the code that Orbel called', async () => {
  const lines: string[] = [];
  const failures = failuresOf(lines);
  const refused = Object.assign(new Error('refused'), { code: 'ECONNREFUSED', syscall: 'connect' });
  const errors = [new Error('mine'), refused, new BrokenRule('named')];

  for (const error of errors) {
    await expect(failures.run(() => Promise.reject(error))).rejects.toBe(error);
    failures.answer(exchange, error);
  }

  await expect(failures.run(() => Promise.reject(new Error('text')).catch(() => 1))).resolves.toBe(1);
  expect(lines.map((line) => readLine(line).origin)).toEqual(['product', 'unknown', 'product']);
});
