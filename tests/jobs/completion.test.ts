import { beforeEach, expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';

import { Completion } from '../../src/jobs/completion.ts';
import { type HandledJob, job } from '../../src/jobs/job.ts';
import { JobQueue } from '../../src/jobs/queue.ts';
import { JobRuns, type TakenJob } from '../../src/jobs/runs.ts';
import { createConfig } from '../../src/config/index.ts';
import { Log } from '../../src/log/index.ts';
import { JobRegistry } from '../../src/jobs/registry.ts';
import { FaultyDatabase, outage } from './faulty.ts';

const send = job('orders.send', z.object({}));
const lines: string[] = [];

let faulty = await FaultyDatabase.create();

beforeEach(async () => {
  faulty = await FaultyDatabase.create();
  lines.length = 0;
  await sql`CREATE TABLE receipts (number INTEGER)`.execute(faulty.database.queries);
  await new JobQueue(faulty.database).add({
    name: send.name,
    payload: '{}',
    priority: 'normal',
    maxAttempts: 10,
    retryWait: 30,
    lease: 300,
  });
});

async function writeReceipt(): Promise<string> {
  await sql`INSERT INTO receipts VALUES (7)`.execute(faulty.database.queries);

  return 'written';
}

/** How many jobs and receipts there are. */
async function counts(): Promise<readonly number[]> {
  const { rows } = await sql<{ jobs: number; receipts: number }>`SELECT (SELECT COUNT(*) FROM orbel_jobs) AS jobs,
    (SELECT COUNT(*) FROM receipts) AS receipts`.execute(faulty.database.queries);

  return rows.flatMap(({ jobs, receipts }) => [jobs, receipts]);
}

async function takenJob(): Promise<Readonly<{ taken: TakenJob; completion: Completion }>> {
  const runs = new JobRuns(faulty.database, [send.name]);
  const [found] = (await runs.find(1)).jobs;
  const taken = found && (await runs.take(found));

  if (taken === undefined) {
    throw new Error('No job is due.');
  }

  return { taken, completion: new Completion({ database: faulty.database, runs, job: taken }) };
}

/** Has a worker run the job. */
function runWith(run: HandledJob['run']): Promise<number> {
  const logger = new Log(createConfig({ writeLog: (line) => lines.push(line) }));
  const registry = new JobRegistry(faulty.database, { jobMaxAttempts: 10, jobLease: 300, jobPollInterval: 10, logger });

  registry.handle([{ job: send, run }]);

  return registry.worker().runDue();
}

function messages(): readonly string[] {
  return lines.map((line) => (JSON.parse(line) as { message: string }).message);
}

test('the effect and the end of a job are kept together', async () => {
  const { completion } = await takenJob();

  expect(await completion.hasEnded()).toBe(false);
  expect(await completion.complete(writeReceipt)).toBe('written');
  expect([await completion.hasEnded(), completion.isUnsure]).toEqual([true, false]);
  expect(await counts()).toEqual([0, 1]);
});

test('an effect that fails is undone with the end', async () => {
  const { completion } = await takenJob();
  const failing = completion.complete(async () => {
    await writeReceipt();
    throw new Error('no paper');
  });

  await expect(failing).rejects.toThrow('no paper');
  expect([await completion.hasEnded(), completion.isUnsure]).toEqual([false, false]);
  expect(await counts()).toEqual([1, 0]);
});

test('once the lease ended, the effect does not take place', async () => {
  const { completion } = await takenJob();

  await sql`UPDATE orbel_jobs SET lease_id = 'other'`.execute(faulty.database.queries);
  await expect(completion.complete(writeReceipt)).rejects.toThrow('The lease of the job orders.send ended');
  expect(await counts()).toEqual([1, 0]);
});

test('a second end in an attempt is refused, even after one that failed', async () => {
  const { completion } = await takenJob();

  await expect(completion.complete(() => Promise.reject(new Error('no paper')))).rejects.toThrow('no paper');
  await expect(completion.complete(writeReceipt)).rejects.toThrow('calls job.complete twice');
  expect(await counts()).toEqual([1, 0]);
});

test('an end inside a transaction is refused: that one may still be undone', async () => {
  const { completion } = await takenJob();
  const nested = faulty.database.transaction(() => completion.complete(writeReceipt));

  await expect(nested).rejects.toThrow('calls job.complete in a transaction');
  expect(await counts()).toEqual([1, 0]);
});

test('a worker has nothing to write after the end of its job, which is said once', async () => {
  expect(await runWith((_payload, { complete }) => complete(writeReceipt))).toBe(1);
  expect(await counts()).toEqual([0, 1]);
  expect(messages()).toEqual(['job done']);
});

test('a worker waits for an end that the handler did not wait for', async () => {
  await runWith((_payload, { complete }) => {
    void complete(writeReceipt);
  });
  expect(await counts()).toEqual([0, 1]);
  expect(messages()).toEqual(['job done']);
});

test('a handler that fails after the end does not run again', async () => {
  const failing = runWith(async (_payload, { complete }) => {
    await complete(writeReceipt);
    throw new Error('no paper');
  });

  await expect(failing).rejects.toThrow('no paper');
  expect(await counts()).toEqual([0, 1]);
  expect(messages()).toEqual(['job done', 'a job failed after its end, and does not run again']);
});

test('an effect that fails is a failure of the attempt', async () => {
  const failing = runWith((_payload, { complete }) => complete(() => Promise.reject(new Error('no paper'))));

  await expect(failing).rejects.toThrow('no paper');
  expect(await counts()).toEqual([1, 0]);
  expect(messages()).toEqual(['job failed, and will run again']);
});

test.each([
  [true, [0, 1], []],
  [false, [1, 0], ['job failed, and will run again']],
])('a connection lost during the commit, kept: %p, says what is true', async (isAfter, kept, said) => {
  const failing = runWith((_payload, { complete }) => {
    faulty.faults.push({ query: 'commit', error: outage('lost'), isAfter });

    return complete(writeReceipt);
  });

  await expect(failing).rejects.toThrow('a database that is lost');
  expect(await counts()).toEqual(kept);
  expect(messages()).toEqual(said);
});
