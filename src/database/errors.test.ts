import { expect, test } from 'bun:test';

import { MissingRowError, TakenError } from './errors.ts';

test('a missing row names its table and its id', () => {
  expect(new MissingRowError('users', 42).message).toBe('Nothing in users has the id 42.');
});

test('a taken value names its field and keeps its cause', () => {
  const cause = new Error('constraint');
  const taken = new TakenError('email', cause);

  expect([taken.field, taken.message, taken.cause]).toEqual(['email', 'The email field is already taken.', cause]);
});
