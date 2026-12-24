import { afterEach, expect, jest, test } from 'bun:test';

import { inTime } from '../../src/problem/patience.ts';

afterEach(() => {
  jest.useRealTimers();
});

test('a work gives its value or its error', async () => {
  expect(await inTime(() => 3, 'The queue')).toBe(3);
  await expect(inTime(() => Promise.reject(new Error('down')), 'The queue')).rejects.toThrow('down');
});

test('a work that hangs is an error after 5 seconds, and its own error comes too late to matter', async () => {
  const hanging = Promise.withResolvers<undefined>();

  jest.useFakeTimers();

  const waiting = inTime(() => hanging.promise, 'The queue');

  jest.advanceTimersByTime(5000);
  await expect(waiting).rejects.toThrow('The queue did not answer in time.');
  hanging.reject(new Error('down'));
  await Promise.resolve();
});
