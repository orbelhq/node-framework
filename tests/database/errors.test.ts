import { expect, test } from 'bun:test';

import { ConflictError } from '../../src/database/errors.ts';
import { RefusedError } from '../../src/domain/index.ts';

test('a conflict is the refusal of a rule, and keeps its cause out of its message', () => {
  const conflict = new ConflictError(new Error('users_email_key'));

  expect(conflict).toBeInstanceOf(RefusedError);
  expect(conflict.message).not.toContain('users_email_key');
  expect(conflict.cause).toEqual(new Error('users_email_key'));
});
