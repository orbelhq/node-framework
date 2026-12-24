import type { Worker } from 'node:worker_threads';
import { expect, test } from 'bun:test';

import { stopped, SqliteThread } from '../../src/database/sqlite-thread.ts';

const slow =
  'WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000000) SELECT count(*) FROM n';

test('a slow query leaves the thread of the server free', async () => {
  const thread = new SqliteThread(':memory:');
  const order: string[] = [];
  const asked = thread.ask({ action: 'run', text: slow }).then(() => order.push('query'));

  setImmediate(() => order.push('server'));
  await asked;
  expect(order).toEqual(['server', 'query']);
  await thread.close();
  expect(thread.isStopped).toBe(true);
});

test('an error keeps its message and its codes', async () => {
  const thread = new SqliteThread(':memory:');

  await expect(thread.ask({ action: 'script', text: 'NOPE' })).rejects.toMatchObject({
    message: 'near "NOPE": syntax error',
    errcode: 1,
  });
  await thread.close();
});

test('a thread that stops fails the queries that wait, and those that follow', async () => {
  const started = new Promise<Worker>((resolve) => process.once('worker', resolve));
  const thread = new SqliteThread(':memory:');
  const waiting = thread.ask({ action: 'run', text: slow });
  const worker = await started;

  await Promise.all([worker.terminate(), expect(waiting).rejects.toMatchObject({ errcode: stopped })]);
  await expect(thread.ask({ action: 'run', text: 'SELECT 1' })).rejects.toMatchObject({ errcode: stopped });
  await thread.close();
});
