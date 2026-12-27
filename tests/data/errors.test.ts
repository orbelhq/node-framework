import { expect, test } from 'bun:test';

import { ConflictError, TakenError } from '../../src/data/errors.ts';

test('a taken value names its field', () => {
  const taken = new TakenError('email');

  expect([taken.field, taken.message]).toEqual(['email', 'The email field is already taken.']);
});

test('a conflict keeps its cause out of its message', () => {
  const conflict = new ConflictError(new Error('users_email_key'));

  expect(conflict.message).not.toContain('users_email_key');
  expect(conflict.cause).toEqual(new Error('users_email_key'));
});
