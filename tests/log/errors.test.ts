import { inspect } from 'node:util';
import { expect, test } from 'bun:test';

import { describeError, withoutValues } from '../../src/log/errors.ts';

function failure(message: string, facts: object): Error {
  return Object.assign(new Error(message), facts);
}

// As `pg` 8 and `mysql2` 3 give them.
const refusals: readonly (readonly [string, Error, object])[] = [
  [
    'a duplicate on PostgreSQL',
    failure('duplicate key value violates unique constraint "users_email_key"', {
      severity: 'ERROR',
      code: '23505',
      detail: 'Key (email)=(secret@x) already exists.',
      table: 'users',
      constraint: 'users_email_key',
    }),
    { code: '23505', table: 'users', constraint: 'users_email_key' },
  ],
  [
    'a text that is no number on PostgreSQL',
    failure('invalid input syntax for type integer: "secret@x"', { severity: 'ERROR', code: '22P02' }),
    { code: '22P02' },
  ],
  [
    'a duplicate on MySQL',
    failure("Duplicate entry 'secret@x' for key 'users.email'", {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
      sqlState: '23000',
      sql: "INSERT INTO users VALUES ('secret@x')",
      sqlMessage: "Duplicate entry 'secret@x' for key 'users.email'",
    }),
    { code: 'ER_DUP_ENTRY', errno: 1062, sqlState: '23000' },
  ],
  [
    'a syntax on MySQL, which quotes the query',
    failure("You have an error near 'secret@x'", { code: 'ER_PARSE_ERROR', errno: 1064, sqlState: '42000' }),
    { code: 'ER_PARSE_ERROR', errno: 1064 },
  ],
];

test.each(refusals)('%s is told without its value, however deep it is', (_case, error, facts) => {
  const around = new Error('The import failed.', { cause: error });

  expect(describeError(error)).toMatchObject(facts);
  expect(describeError(error).stack).toContain('errors.test.ts');
  expect(describeError(around)).toMatchObject({ message: 'The import failed.', cause: facts });
  expect(withoutValues(around)).toMatchObject({ message: 'The import failed.', cause: facts });

  const deep = [1, 2, 3, 4, 5].reduce((cause, level) => new Error(`level ${String(level)}`, { cause }), error);
  const told = [error, around, deep, new AggregateError([around], 'all')].flatMap((one) => [
    describeError(one),
    withoutValues(one),
  ]);

  expect(inspect(told, { depth: 9, showHidden: true })).not.toContain('secret@x');
});

test('a query that is wrong names its column', () => {
  const [pg, mysql] = [
    failure('column "nope" does not exist', { severity: 'ERROR', code: '42703' }),
    failure("Unknown column 'nope' in 'field list'", { code: 'ER_BAD_FIELD_ERROR', sqlState: '42S22' }),
  ];

  expect([describeError(pg).message, describeError(mysql).message]).toEqual([pg.message, mysql.message]);
});

test('another error stays the same one, with the code of the network', () => {
  const refused = failure('connect ECONNREFUSED', { code: 'ECONNREFUSED', port: 1n });

  expect(withoutValues(refused)).toBe(refused);
  expect(withoutValues(new AggregateError([refused], 'all'))).toBeInstanceOf(AggregateError);
  expect(withoutValues('text')).toBe('text');
  expect(Object.keys(describeError(refused))).toEqual(['name', 'message', 'stack', 'code']);
});

test('the causes are told three deep, even when one is its own cause', () => {
  const loop = new Error('loop');

  loop.cause = loop;

  expect(JSON.stringify(describeError(loop)).match(/"message":"loop"/g)).toHaveLength(4);
  expect(withoutValues(loop)).toMatchObject({ message: 'loop', cause: { message: 'loop' } });
  expect(describeError(new Error('no', { cause: { secret: 1n } }))).not.toHaveProperty('cause');
});
