import { expect, test } from 'bun:test';

import { NotFoundError, RefusedError } from '../../src/domain/errors.ts';

test('a refusal keeps its message, and says its kind in the log', () => {
  const [refused, missing] = [new RefusedError('Already paid.'), new NotFoundError('No such seat.')];

  expect([refused.name, refused.message]).toEqual(['RefusedError', 'Already paid.']);
  expect([missing.name, missing.message]).toEqual(['NotFoundError', 'No such seat.']);
});
