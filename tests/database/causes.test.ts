import { expect, test } from 'bun:test';

import { causesOf } from '../../src/database/causes.ts';
import { ConflictError } from '../../src/database/errors.ts';
import { NotFoundError, RefusedError } from '../../src/domain/index.ts';
import { Problem } from '../../src/problem/index.ts';

const cause = new Error('unique');

test('an error is read with its causes, and one that names itself ends', () => {
  const wrapped = new Error('Failed query', { cause });
  const loop = new Error('loop');

  loop.cause = loop;
  expect([causesOf(wrapped), causesOf('text')]).toEqual([[wrapped, cause], []]);
  expect(causesOf(loop)).toEqual([loop, loop, loop, loop]);
});

test('what the project has decided hides its cause, and a conflict does not', () => {
  const decided = [
    new RefusedError('no', { cause }),
    new NotFoundError('no', { cause }),
    new Problem(500, '', { cause }),
  ];
  const conflict = new ConflictError(cause);

  expect(decided.map(causesOf)).toEqual([[], [], []]);
  expect(causesOf(conflict)).toEqual([conflict, cause]);
});
