import { expect, test } from 'bun:test';

import { ConflictError, MissingRowError, TakenError } from '../../src/store/errors.ts';

test('a missing row names its table and its id', () => {
  expect(new MissingRowError('users', 42).message).toBe('Nothing in users has the id 42.');
});

test('a taken value names its field', () => {
  const taken = new TakenError('email');

  expect([taken.field, taken.message]).toEqual(['email', 'The email field is already taken.']);
});

test('a conflict keeps its cause out of its message', () => {
  const conflict = new ConflictError(new Error('users_email_key'));

  expect(conflict.message).not.toContain('users_email_key');
  expect(conflict.cause).toEqual(new Error('users_email_key'));
});
