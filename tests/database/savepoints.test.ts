import { expect, test } from 'bun:test';

import { Savepoints } from '../../src/database/savepoints.ts';

function newSavepoints(names = ['one', 'two']): Savepoints {
  return new Savepoints(() => String(names.shift()));
}

/** What the connection is asked in place of each statement. */
function sent(statements: readonly unknown[]): readonly unknown[] {
  const savepoints = newSavepoints();

  return statements.map((statement) => savepoints.translate({ method: 'query', inputs: [statement] }).inputs[0]);
}

test('a transaction is a savepoint, and one inside it another', () => {
  expect(sent(['begin', 'START  TRANSACTION', 'rollback', 'commit;'])).toEqual([
    'SAVEPOINT one',
    'SAVEPOINT two',
    'ROLLBACK TO SAVEPOINT two',
    'RELEASE SAVEPOINT one',
  ]);
  expect(sent([' BEGIN WORK', 'ABORT', 'begin transaction', 'END'])).toEqual([
    'SAVEPOINT one',
    'ROLLBACK TO SAVEPOINT one',
    'SAVEPOINT two',
    'RELEASE SAVEPOINT two',
  ]);
});

test('a statement in an object keeps what comes with it', () => {
  expect(sent([{ text: 'begin', values: [] }, { sql: 'rollback' }])).toEqual([
    { text: 'SAVEPOINT one', values: [] },
    { sql: 'ROLLBACK TO SAVEPOINT one' },
  ]);
});

test('the methods of mysql2 send the same statements, with their callback', () => {
  const savepoints = newSavepoints();
  const done = (): void => undefined;
  const calls = ['beginTransaction', 'rollback'].map((method) => savepoints.translate({ method, inputs: [done] }));

  expect(calls).toEqual([
    { method: 'query', inputs: ['SAVEPOINT one', done] },
    { method: 'query', inputs: ['ROLLBACK TO SAVEPOINT one', done] },
  ]);
});

const inside = [
  'savepoint sp1',
  'release savepoint sp1',
  'rollback to savepoint sp1',
  'ROLLBACK WORK TO sp1',
  'SELECT 1',
  { text: 'UPDATE users SET name = $1' },
  undefined,
];

test('any other statement and any other method stay as they are', () => {
  const call = { method: 'on', inputs: ['end'] };

  expect(sent(inside)).toEqual(inside);
  expect(newSavepoints().translate(call)).toBe(call);
});

test.each(['commit', 'END', 'ABORT', 'rollback', 'ROLLBACK WORK', 'COMMIT AND CHAIN', { sql: 'commit' }])(
  '%j without a transaction of the ORM is refused',
  (statement) => {
    expect(() => sent([statement])).toThrow('Orbel starts and ends the transaction');
  },
);

test.each(['release', 'end', 'destroy'])('%s does not give the connection back', (method) => {
  expect(() => newSavepoints().translate({ method, inputs: [] })).toThrow('Orbel starts and ends the transaction');
});

test.each(['BEGIN ISOLATION LEVEL SERIALIZABLE', 'START TRANSACTION READ ONLY'])(
  'an option that a savepoint cannot have is refused: %s',
  (statement) => {
    expect(() => sent([statement])).toThrow('it has no option of its own');
  },
);
