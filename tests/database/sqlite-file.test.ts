import { expect, test } from 'bun:test';

import { answerOn, type SqliteRequest, useWriteAheadLog } from '../../src/database/sqlite-file.ts';

function refusal(errcode: number): Error {
  return Object.assign(new Error(`refused: ${String(errcode)}`), { errcode });
}

test('the log of a new file is asked for again when other processes ask for it too', () => {
  const answers = [refusal(5), undefined];
  const ask = (): void => {
    const error = answers.shift();

    if (error !== undefined) {
      throw error;
    }
  };

  useWriteAheadLog({ exec: ask });
  expect(answers).toEqual([]);
  answers.push(refusal(5), refusal(10));
  expect(() => {
    useWriteAheadLog({ exec: ask }, Date.now());
  }).toThrow('refused: 5');
  expect(() => {
    useWriteAheadLog({ exec: ask });
  }).toThrow('refused: 10');
});

function ask(requests: readonly SqliteRequest[], path = ':memory:'): readonly unknown[] {
  const answers: unknown[] = [];

  requests.forEach(answerOn({ postMessage: (answer) => answers.push(answer) }, path));

  return answers;
}

const numbers = 'SELECT value FROM json_each(?)';

test('a file answers each request in its order, and says whether a transaction goes on', () => {
  const answers = ask([
    { action: 'script', text: 'CREATE TABLE flags (active INTEGER); BEGIN;' },
    { action: 'run', text: 'INSERT INTO flags VALUES (?)', parameters: [true] },
    { action: 'run', text: 'SELECT active FROM flags' },
    { action: 'run', text: 'COMMIT' },
    { action: 'close' },
  ]);

  expect(answers).toMatchObject([
    { rows: [], isInTransaction: true },
    { rows: [], changes: 1, lastId: 1, isInTransaction: true },
    { rows: [{ active: 1 }], isInTransaction: true },
    { isInTransaction: false },
    { rows: [], isInTransaction: false },
  ]);
});

const seats: readonly SqliteRequest[] = [
  { action: 'script', text: 'CREATE TABLE seats (free BOOLEAN, tags JSON, note TEXT, held_at TEXT)' },
  {
    action: 'run',
    text: 'INSERT INTO seats VALUES (?, ?, ?, ?)',
    parameters: [false, '["a"]', '["a"]', new Date('2026-01-01T10:00:00Z')],
  },
  { action: 'run', text: "INSERT INTO seats VALUES (NULL, NULL, NULL, NULL), ('no', 1, '', '')" },
];
const readSeats = 'SELECT free, tags AS labels, note, held_at FROM seats';
const readings: readonly (readonly SqliteRequest[])[] = [
  [{ action: 'run', text: readSeats }],
  [
    { action: 'open', text: readSeats },
    { action: 'next', parameters: [9] },
  ],
];

test.each(readings)('a boolean and a JSON are read as such, by the type of their column', (...reading) => {
  const answer = ask([...seats, ...reading]).at(-1) as { readonly rows: readonly object[] };

  expect(answer.rows.map((row) => ({ ...row }))).toEqual([
    { free: false, labels: ['a'], note: '["a"]', held_at: '2026-01-01T10:00:00.000Z' },
    { free: null, labels: null, note: null, held_at: null },
    { free: 'no', labels: 1, note: '', held_at: '' },
  ]);
});

test('of two columns that share a name, the type of the last one counts', () => {
  const text = 'SELECT free AS value, note AS value, note AS other, free AS other FROM seats';
  const answer = ask([...seats, { action: 'run', text }]).at(-1) as { readonly rows: readonly object[] };

  expect({ ...answer.rows[0] }).toEqual({ value: '["a"]', other: false });
});

test('a query is read in parts, and what is left of it once it ends is not', () => {
  const next: SqliteRequest = { action: 'next', parameters: [2] };
  const open: SqliteRequest = { action: 'open', text: numbers, parameters: ['[1, 2, 3]'] };
  const answers = ask([open, next, next, next, open, next, { action: 'end' }, next]);

  expect(answers.map((answer) => (answer as { rows: unknown[] }).rows.length)).toEqual([0, 2, 1, 0, 0, 2, 0, 0]);
});

test('a failure is an answer, with its codes', () => {
  expect(ask([{ action: 'run', text: 'NOPE' }, { action: 'close' }])).toMatchObject([
    { rows: [], isInTransaction: false, failure: { errcode: 1, message: 'near "NOPE": syntax error' } },
    { rows: [] },
  ]);
  expect(ask([{ action: 'run', text: 'SELECT 1' }], `${import.meta.path}/no/folder`)).toMatchObject([
    { failure: { code: 'ENOTDIR' } },
  ]);
});
