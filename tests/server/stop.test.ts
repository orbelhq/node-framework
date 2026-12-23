import { afterEach, expect, test } from 'bun:test';

import { Logger } from '../../src/config/index.ts';
import { Stop } from '../../src/server/stop.ts';

let stop: Stop | undefined;

function newStop(lines: string[]): Stop {
  stop = new Stop(new Logger('info', (line) => lines.push(line)));

  return stop;
}

afterEach(() => {
  process.emit('SIGTERM');
  stop?.release();
});

test('a signal stops the process without an error, and a second one finds no listener', async () => {
  const lines: string[] = [];
  const { code } = newStop(lines);

  process.emit('SIGINT');
  expect([await code, lines]).toEqual([0, []]);
  expect([process.listenerCount('SIGTERM'), process.listenerCount('SIGINT')]).toEqual([0, 0]);
});

test.each(['uncaughtException', 'unhandledRejection'] as const)(
  '%s is logged, then stops the process',
  async (name) => {
    const lines: string[] = [];
    const { code } = newStop(lines);

    process.emit(name, new Error('nobody waits'), Promise.resolve() as never);
    process.emit(name, new Error('a second one'), Promise.resolve() as never);

    expect(await code).toBe(1);
    expect(lines).toHaveLength(2);
    expect(JSON.parse(String(lines[0]))).toMatchObject({ level: 'error', error: { message: 'nobody waits' } });
  },
);

test('once released, the errors are those of the process again', () => {
  const before = process.listenerCount('uncaughtException');

  newStop([]).release();
  expect(process.listenerCount('uncaughtException')).toBe(before);
});
