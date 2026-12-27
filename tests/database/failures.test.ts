import { expect, test } from 'bun:test';

import { Failures } from '../../src/database/failures.ts';
import { sqlite } from '../../src/database/sqlite.ts';

const failures = new Failures(sqlite);
const failure = (errcode: unknown): Error => Object.assign(new Error('refused'), { errcode });
const wrapped = (cause: Error): Error => new Error('Failed query', { cause });

test('a conflict and an outage are known however they are wrapped', () => {
  const [duplicate, silent] = [failure(2067), failure('ECONNREFUSED')];

  expect([duplicate, wrapped(duplicate), silent].map((error) => failures.conflictOf(error)?.cause)).toEqual([
    duplicate,
    duplicate,
    undefined,
  ]);
  expect([silent, wrapped(silent), duplicate].map((error) => failures.outageOf(error))).toEqual([
    'busy',
    'busy',
    undefined,
  ]);
});

test('an error keeps the database that it comes from, and what the server said of it', () => {
  const [known, other] = [failure(1), failure(1)];

  failures.hearFrom('replica')(known);
  failures.hearFrom('primary')('text');
  failures.refused(known);
  expect([known, wrapped(known), other].map((error) => failures.originOf(error))).toEqual([
    'replica',
    'replica',
    undefined,
  ]);
  expect([wrapped(known), other].map((error) => failures.outageOf(error))).toEqual(['busy', undefined]);
});
