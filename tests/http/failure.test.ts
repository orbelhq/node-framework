import { type Driver, sql } from 'kysely';
import { expect, test } from 'bun:test';

import { createConfig } from '../../src/config/index.ts';
import { type Connection, Database, type DatabaseDriver, type Queries } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { NotFoundError, RefusedError } from '../../src/domain/index.ts';
import { ConflictError, MissingRowError, TakenError } from '../../src/data/index.ts';
import { Problem } from '../../src/problem/index.ts';
import { answerError, invalid, outageProblem } from '../../src/http/failure.ts';
import { Logger } from '../../src/log/index.ts';

const request = new Request('http://localhost/v1/users?token=secret');
const exchange = { request, url: new URL(request.url), id: 'abc', address: '127.0.0.1' };

async function answer(error: unknown, debug = false): Promise<{ readonly body: unknown; readonly log: string }> {
  const lines: string[] = [];
  const logger = new Logger('info', (line) => lines.push(line));
  const response = answerError(createConfig({ logger, debug }), exchange, error);

  return { body: await response.json(), log: lines.join('') };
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
  const { body, log } = await answer(error);

  expect(body).toMatchObject(document);
  expect(log).toBe('');
});

test('an internal error is logged, and hidden from the client', async () => {
  const { body, log } = await answer(new Error('password of the database'));

  expect(body).toEqual({
    type: 'about:blank',
    title: 'Internal Server Error',
    status: 500,
    instance: 'urn:orbel:request:abc',
  });
  expect(JSON.parse(log)).toMatchObject({
    level: 'error',
    message: 'internal error',
    status: 500,
    method: 'GET',
    path: '/v1/users',
    request_id: 'abc',
  });
  expect([log.includes('password of the database'), log.includes('secret')]).toEqual([true, false]);
});

test('debug shows the message of an internal error', async () => {
  expect([(await answer(new Error('no'), true)).body, (await answer('text', true)).body]).toMatchObject([
    { status: 500, detail: 'no' },
    { status: 500, detail: 'text' },
  ]);
});

test('the cause of a 503 is logged, and its detail is answered', async () => {
  const { body, log } = await answer(new Problem(503, 'Later.', { cause: new Error('queue down') }));

  expect(body).toMatchObject({ status: 503, detail: 'Later.' });
  expect(JSON.parse(log)).toMatchObject({ message: 'outage', status: 503, error: { message: 'queue down' } });
});

const open = (): Connection => sqlite.open('sqlite::memory:');
const inMemory = { ...sqlite, schemes: ['server'], open, openReplica: open };

test.each([
  ['busy', '1', 'The API is busy. Try again in a moment.'],
  ['lost', null, 'The API lost its connection to the data. Read what is stored before you send a change again.'],
] as const)('a database that is %s is a 503', async (outage, retryAfter, detail) => {
  const database = new Database('server://main', [{ ...inMemory, outageOf: () => outage }]);
  const problem = await outageProblem(database, new Error('server is gone'));
  const { body, log } = await answer(problem);

  expect(body).toMatchObject({ status: 503, detail });
  expect(new Headers((problem as Problem).headers).get('Retry-After')).toBe(retryAfter);
  expect(log).toContain('server is gone');
});

// What the log says of a query that fails on these queries of a database, when each failure is an outage.
async function loggedOf(driver: DatabaseDriver, queriesOf: (database: Database) => Queries): Promise<object> {
  const database = new Database('server://main', [{ ...driver, outageOf: () => 'busy' }], {
    readUrl: 'server://replica',
  });
  const error: unknown = await sql`NOPE`.execute(queriesOf(database)).catch((failure: unknown) => failure);

  return JSON.parse((await answer(outageProblem(database, error))).log) as object;
}

const unreachable = (): Connection => {
  const { dialect, ...connection } = open();
  const createDriver = (): Driver =>
    Object.assign(dialect.createDriver(), { acquireConnection: () => Promise.reject(new Error('refused')) });

  return { ...connection, dialect: { ...dialect, createDriver } };
};

test.each([
  ['answers with an error', inMemory, 'syntax error'],
  ['cannot be reached', { ...inMemory, open: unreachable, openReplica: unreachable }, 'refused'],
])('the log says whether the database that %s is the replica', async (_, driver, message) => {
  const logged = { message: 'outage', error: { message: expect.stringContaining(message) as string } };

  expect(await loggedOf(driver, ({ queries }) => queries)).toMatchObject({ ...logged, database: 'primary' });
  expect(await loggedOf(driver, ({ replica }) => replica.queries)).toMatchObject({ ...logged, database: 'replica' });
});

test('the log names no database for an outage of another service', async () => {
  const database = new Database('server://main', [{ ...inMemory, outageOf: () => 'lost' }]);
  const { log } = await answer(outageProblem(database, new Error('ECONNRESET')));

  expect(JSON.parse(log)).not.toHaveProperty('database');
});

test('an error that is no outage stays as it is', async () => {
  const error = new Error('no such column');

  expect(await outageProblem(new Database('sqlite::memory:'), error)).toBe(error);
});

test('a 405 that names no method is a fault of the code', async () => {
  const { body, log } = await answer(new Problem(405, 'No.'));

  expect(body).toMatchObject({ status: 500 });
  expect(log).toContain('A 405 names the methods of its path');
  expect((await answer(new Problem(405, 'No.', { headers: { allow: 'GET' } }))).body).toMatchObject({ status: 405 });
});

test('a failure after the client left is a line for debug, unless the code is wrong', () => {
  const lines: string[] = [];
  const config = createConfig({ logger: new Logger('debug', (line) => lines.push(line)) });
  const left = { ...exchange, request: new Request(request.url, { signal: AbortSignal.abort() }) };
  const statuses = [new Error('aborted'), new TypeError('no such method'), new ReferenceError('no such name')].map(
    (error) => answerError(config, left, error).status,
  );

  expect(statuses).toEqual([499, 500, 500]);
  expect(lines.map((line) => (JSON.parse(line) as { level: string }).level)).toEqual(['debug', 'error', 'error']);
  expect(JSON.parse(String(lines[0]))).toMatchObject({ message: 'request cancelled', status: 499 });
});
