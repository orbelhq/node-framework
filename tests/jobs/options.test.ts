import { expect, test } from 'bun:test';

import { isKey, type JobOptions, settingsOf, timeOf } from '../../src/jobs/options.ts';

const defaults = { maxAttempts: 10, lease: 300 };

test('a job without options has those of the API', () => {
  expect(settingsOf({}, defaults)).toEqual({ priority: 'normal', maxAttempts: 10, retryWait: 30, lease: 300 });
  expect(settingsOf({ lease: undefined, priority: undefined }, defaults)).toMatchObject({
    lease: 300,
    priority: 'normal',
  });
});

test('each option is read, a time in milliseconds', () => {
  const given = {
    at: new Date(1000),
    key: 'order:7',
    priority: 'high',
    maxAttempts: 1,
    retryWait: 3600,
    lease: 1,
    expiresAt: new Date(2000),
  } satisfies JobOptions;

  expect(settingsOf(given, defaults)).toEqual({ ...given, at: 1000, expiresAt: 2000 });
});

const wrong: readonly (readonly [string, JobOptions])[] = [
  ['at', { at: new Date('never') }],
  ['expiresAt', { expiresAt: new Date('never') }],
  ['maxAttempts', { maxAttempts: 0 }],
  ['maxAttempts', { maxAttempts: 2 ** 31 }],
  ['retryWait', { retryWait: 0 }],
  ['retryWait', { retryWait: 3601 }],
  ['retryWait', { retryWait: 1.5 }],
  ['lease', { lease: 0 }],
  ['priority', { priority: 'urgent' as 'high' }],
];

test.each(wrong)('a wrong %s is refused: %p', (name, options) => {
  expect(() => settingsOf(options, defaults)).toThrow(`The ${name} field must be`);
});

test.each(['', 'a b', 'é', 'a\n', 'a'.repeat(201)])('%j is no key, and the refusal does not repeat it', (key) => {
  expect(isKey(key)).toBe(false);
  expect(() => settingsOf({ key }, defaults)).toThrow(/^The options of a job are wrong\. The key field [a-z ]+\.$/);
});

test.each(['a', 'Order_7.a:b/c-d', 'a'.repeat(200)])('%s is a key', (key) => {
  expect(isKey(key)).toBe(true);
  expect(settingsOf({ key }, defaults).key).toBe(key);
});

test('a time is read in milliseconds, and an invalid one refused', () => {
  expect(timeOf(new Date(5))).toBe(5);
  expect(() => timeOf(new Date('never'))).toThrow('The time field must be of type date.');
});
