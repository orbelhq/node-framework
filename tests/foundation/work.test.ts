import { setTimeout } from 'node:timers/promises';
import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { z } from 'zod';

import type { Config } from '../../src/config/index.ts';
import { work } from '../../src/foundation/work.ts';
import { App } from '../../src/http/index.ts';
import { job } from '../../src/jobs/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { createJobsTables } from '../jobs/tables.ts';

const send = job('orders.send', z.object({ number: z.int() }));
const lines: string[] = [];
const { timeouts } = testConfig();

afterEach(() => {
  mock.restore();
  lines.length = 0;
});

/** An application with a job that waits, and what does it. */
async function appWith(run: () => unknown, settings: Partial<Config> = {}): Promise<App> {
  const log = { logLevel: 'info', writeLog: (line: string) => lines.push(line) } as const;
  const app = new App(testConfig({ ...log, jobPollInterval: 10, ...settings })).jobs(() => [send.handle(run)]);

  await createJobsTables(app.database);
  await app.queue(send).enqueue('orders.send', { number: 7 });

  return app;
}

function messages(): readonly string[] {
  return lines.map((line) => (JSON.parse(line) as { message: string }).message);
}

test('the process runs the jobs until a signal, lets the last one end, then closes the application', async () => {
  const app = await appWith(async () => {
    process.emit('SIGTERM');
    await setTimeout(20);
  });

  await work(app, import.meta.dirname);
  expect(messages()).toEqual(['working', 'shutting down', 'job done']);
  await expect(app.database.ping()).rejects.toThrow();
  expect(process.listenerCount('SIGTERM')).toBe(0);
});

test('a job that lasts longer than the time to stop is cut, with the code 1', async () => {
  const exit = spyOn(process, 'exit').mockReturnValue(undefined as never);
  const held = Promise.withResolvers<undefined>();
  const app = await appWith(
    () => {
      process.emit('SIGTERM');

      return held.promise;
    },
    { timeouts: { ...timeouts, shutdown: 0.01 } },
  );

  await work(app, import.meta.dirname);
  expect(exit.mock.calls).toEqual([[1]]);
  expect(messages().at(-1)).toBe('the job in progress is cut: it runs again at the end of its lease');
});

test('an error that nobody caught lets the job end, then exits with the code 1', async () => {
  const exit = spyOn(process, 'exit').mockReturnValue(undefined as never);

  await work(
    await appWith(() => process.emit('unhandledRejection', new Error('nobody waits'), Promise.resolve() as never)),
    import.meta.dirname,
  );
  expect(exit.mock.calls).toEqual([[1]]);
  expect(messages()).toContain('job done');
});

test('an application without a job does not work, and is closed', async () => {
  const app = new App(testConfig());

  await expect(work(app, import.meta.dirname)).rejects.toThrow('No job has a handler');
  await expect(app.database.ping()).rejects.toThrow();
  expect(process.listenerCount('SIGTERM')).toBe(0);
});
