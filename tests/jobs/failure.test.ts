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

test('the value that a database refused is not kept', () => {
  const refusal = Object.assign(new Error("Duplicate entry 'ada@example.com'"), { sqlState: '23000' });

  expect(messageOfError(refusal)).toContain('23000');
  expect(messageOfError(refusal)).not.toContain('ada');
});
