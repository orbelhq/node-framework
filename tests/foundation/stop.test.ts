import { afterEach, expect, test } from 'bun:test';

import { Stop } from '../../src/foundation/stop.ts';
import { createConfig } from '../../src/config/index.ts';
import { Log } from '../../src/log/index.ts';

let stop: Stop | undefined;

function newStop(lines: string[]): Stop {
  stop = new Stop(new Log(createConfig({ writeLog: (line) => lines.push(line) })));

  return stop;
}

afterEach(() => {
  process.emit('SIGTERM');
  stop?.release();
});

test('a signal stops the process without an error, and a second one finds no listener', async () => {
  const lines: string[] = [];
  const watched = newStop(lines);

  process.emit('SIGINT');
  await watched.asked();
  expect([watched.hasFailed, lines]).toEqual([false, []]);
  expect([process.listenerCount('SIGTERM'), process.listenerCount('SIGINT')]).toEqual([0, 0]);
});

test.each(['uncaughtException', 'unhandledRejection'] as const)(
  '%s is logged, then stops the process',
  async (name) => {
    const lines: string[] = [];
    const watched = newStop(lines);

    process.emit(name, new Error('nobody waits'), Promise.resolve() as never);
    process.emit(name, new Error('a second one'), Promise.resolve() as never);

    await watched.asked();
    expect(watched.hasFailed).toBe(true);
    expect(lines).toHaveLength(2);
    expect(JSON.parse(String(lines[0]))).toMatchObject({ level: 'error', origin: 'unknown', error: { type: 'Error' } });
  },
);

test('an error after the signal is a failure too', () => {
  const watched = newStop([]);

  process.emit('SIGTERM');
  process.emit('uncaughtException', new Error('while it stops'));
  expect(watched.hasFailed).toBe(true);
});

test('once released, the signals and the errors are those of the process again', () => {
  const names = ['SIGTERM', 'uncaughtException'];
  const before = names.map((name) => process.listenerCount(name));

  newStop([]).release();
  expect(names.map((name) => process.listenerCount(name))).toEqual(before);
});
