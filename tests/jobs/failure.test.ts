import { expect, test } from 'bun:test';

import { failureOf, lapseOf, messageOfError, type Trial } from '../../src/jobs/failure.ts';

const trial: Trial = { attempt: 1, maxAttempts: 10, retryWait: 30_000, expiresAt: null };

test('the wait doubles after each failure, up to one hour', () => {
  const waits = [1, 2, 3, 7, 8, 9].map((attempt) => failureOf({ ...trial, attempt }, 0, 'down').nextAt);

  expect(waits).toEqual([30_000, 60_000, 120_000, 1_920_000, 3_600_000, 3_600_000]);
});

test('the last attempt has no other', () => {
  expect(failureOf({ ...trial, attempt: 10 }, 0, 'down')).toEqual({ message: 'down', nextAt: null });
});

test('an attempt that would start once the job expired does not', () => {
  const late = failureOf({ ...trial, expiresAt: 30_000 }, 0, 'a'.repeat(2000));

  expect(failureOf({ ...trial, expiresAt: 30_001 }, 0, 'down').nextAt).toBe(30_000);
  expect(late.nextAt).toBeNull();
  expect(late.message).toEndWith('a; the job expired');
  expect(late.message).toHaveLength(2000);
});

test('a job runs until its last lease ended or its time is over', () => {
  expect(lapseOf(trial, 0)).toBeUndefined();
  expect(lapseOf({ ...trial, attempt: 10, expiresAt: 1 }, 0)).toBeUndefined();
  expect(lapseOf({ ...trial, attempt: 11 }, 0)).toBe('the lease ended');
  expect(lapseOf({ ...trial, expiresAt: 5 }, 5)).toBe('the job expired');
});

test('the message of a failure is cut, without a NUL nor half a character', () => {
  expect(messageOfError(new Error('no\0paper'))).toBe('nopaper');
  expect(messageOfError(new Error('é'.repeat(3000)))).toHaveLength(2000);
  expect(messageOfError(new Error(`${'a'.repeat(1999)}😀`)).isWellFormed()).toBe(true);
});

test('what is thrown always says something', () => {
  expect([messageOfError(new TypeError('')), messageOfError('stopped'), messageOfError(undefined)]).toEqual([
    'TypeError',
    'stopped',
    'undefined',
  ]);
});

// As `pg` 8 and `mysql2` 3 give them.
test.each([
  ['a duplicate on PostgreSQL', { severity: 'ERROR', code: '23505' }, '23505'],
  ['a text that is no number on PostgreSQL', { severity: 'ERROR', code: '22P02' }, '22P02'],
  ['a duplicate on MySQL', { code: 'ER_DUP_ENTRY', errno: 1062, sqlState: '23000' }, '23000'],
  ['a syntax on MySQL, which quotes the query', { code: 'ER_PARSE_ERROR', errno: 1064, sqlState: '42000' }, '42000'],
])('the value that a database refused is not kept: %s', (_case, facts, state) => {
  const message = messageOfError(Object.assign(new Error("Refused 'ada@example.com'"), facts));

  expect(message).toBe(
    `The database refused the query with ${state}. Its message is left out, as it may hold a value.`,
  );
});

test.each([
  ['a column on PostgreSQL', { severity: 'ERROR', code: '42703' }],
  ['a column on MySQL', { code: 'ER_BAD_FIELD_ERROR', sqlState: '42S22' }],
  ['the network', { code: 'ECONNREFUSED' }],
])('a message that names no value is kept: %s', (_case, facts) => {
  expect(messageOfError(Object.assign(new Error('nope is unknown'), facts))).toBe('nope is unknown');
});
