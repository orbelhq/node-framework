import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { expect, test } from 'bun:test';

import * as program from '../../src/database/sqlite-worker.ts';

test('the thread answers the requests that it receives, from the file that it was given', async () => {
  const worker = new Worker(new URL('../../src/database/sqlite-worker.ts', import.meta.url), {
    workerData: ':memory:',
  });

  worker.postMessage({ action: 'run', text: 'SELECT 1 AS one', parameters: [] });
  expect(await once(worker, 'message')).toMatchObject([{ rows: [{ one: 1 }] }]);
  await worker.terminate();
});

test('the program of the thread leaves alone the process that loads it', () => {
  expect(Object.keys(program)).toEqual([]);
});
