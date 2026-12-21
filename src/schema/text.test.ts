import { expect, test } from 'bun:test';

import { refuse } from './schema.ts';
import { string } from './text.ts';

const email = refuse('must be a valid email address');
const url = refuse('must be a valid http or https URL');
const uuid = refuse('must be a UUID');
const date = refuse('must be a date such as 2026-12-31');
const datetime = refuse('must be a date and time such as 2026-12-31T20:00:00Z');

test('a text is a string that is not empty', () => {
  expect(['Ada', '', 3].map((value) => string().check(value))).toEqual([
    { value: 'Ada' },
    refuse('is required'),
    refuse('must be a string'),
  ]);
});

test('a length counts characters, not UTF-16 units', () => {
  const pair = string().min(2).max(2);

  expect(['😀😀', '😀', '😀😀😀', 'abc'].map((value) => pair.check(value))).toEqual([
    { value: '😀😀' },
    refuse('must be at least 2 characters'),
    refuse('must be at most 2 characters'),
    refuse('must be at most 2 characters'),
  ]);
});

test.each(['ada@example.com', "o'neil+tag@mail.example.co.uk"])('%s is an email address', (value) => {
  expect(string().email().check(value)).toEqual({ value });
});

test.each(['ada', 'ada@localhost', 'a b@example.com', 'ada@-example.com', `${'a'.repeat(250)}@example.com`])(
  '%s is no email address',
  (value) => {
    expect(string().email().check(value)).toEqual(email);
  },
);

test('a hostile text costs no more than its length', () => {
  const started = performance.now();

  expect(
    string()
      .email()
      .check(`a@${'a.'.repeat(500_000)}`),
  ).toEqual(email);
  expect(performance.now() - started).toBeLessThan(500);
});

test('a URL is http or https', () => {
  const values = ['https://example.com/a?b=c', 'ftp://example.com', 'javascript:alert(1)', 'http://'];

  expect(values.map((value) => string().url().check(value))).toEqual([
    { value: 'https://example.com/a?b=c' },
    url,
    url,
    url,
  ]);
});

test('a UUID has its five groups', () => {
  const value = '142a5d75-75ea-4634-b9ff-f25e286947e2';

  expect([string().uuid().check(value), string().uuid().check('142a5d75')]).toEqual([{ value }, uuid]);
});

test('a date exists in the calendar', () => {
  const values = ['2028-02-29', '2026-02-29', '2026-13-01', '2026-1-1', '2026-12-31T00:00:00Z'];

  expect(values.map((value) => string().date().check(value))).toEqual([
    { value: '2028-02-29' },
    date,
    date,
    date,
    date,
  ]);
});

test.each(['2026-12-31T20:00:00Z', '2026-12-31T20:00:00.123+02:00'])('%s is a date and time', (value) => {
  expect(string().datetime().check(value)).toEqual({ value });
});

test.each(['2026-12-31', '2026-12-31T20:00:00', '2026-02-30T20:00:00Z', '2026-12-31T24:00:00Z'])(
  '%s is no date and time',
  (value) => {
    expect(string().datetime().check(value)).toEqual(datetime);
  },
);

test('each rule is described', () => {
  expect(string().min(2).max(9).email().jsonSchema()).toEqual({
    type: 'string',
    minLength: 2,
    maxLength: 9,
    format: 'email',
  });
  expect(
    [string().url(), string().uuid(), string().date(), string().datetime()].map((text) => text.jsonSchema()['format']),
  ).toEqual(['uri', 'uuid', 'date', 'date-time']);
});
