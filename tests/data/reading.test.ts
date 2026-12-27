import { expect, test } from 'bun:test';

import { found, sorted } from '../../src/data/reading.ts';
import { NotFoundError } from '../../src/domain/index.ts';

test('a row that is there is given, whatever its value', () => {
  expect([found({ id: 1 }), found(0), found(null)]).toEqual([{ id: 1 }, 0, null]);
});

test('a row that is missing is not found, with the message of the domain if it has one', () => {
  const rows: readonly number[] = [];

  expect(() => found(rows[0])).toThrow(new NotFoundError('Nothing has this id.'));
  expect(() => found(rows[0], 'No order has this number.')).toThrow(new NotFoundError('No order has this number.'));
});

test('a sort names its column and its direction', () => {
  expect([sorted('name'), sorted('-created_at')]).toEqual([
    ['name', 'asc'],
    ['created_at', 'desc'],
  ]);
});
