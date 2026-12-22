import { setImmediate } from 'node:timers/promises';
import { expect, test } from 'bun:test';

import { Queue } from '../../src/store/queue.ts';

test('each work waits for the one before, even when that one fails', async () => {
  const queue = new Queue();
  const steps: string[] = [];
  const step = async (name: string): Promise<string> => {
    steps.push(`${name} starts`);
    await setImmediate();
    steps.push(`${name} ends`);

    return name;
  };
  const failed = queue.run(async () => {
    await step('one');
    throw new Error('no disk');
  });
  const last = queue.run(() => step('two'));

  await expect(failed).rejects.toThrow('no disk');
  expect(await last).toBe('two');
  expect(steps).toEqual(['one starts', 'one ends', 'two starts', 'two ends']);
});
