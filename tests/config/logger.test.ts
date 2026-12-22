import { expect, spyOn, test } from 'bun:test';

import { type Level, levels, Logger } from '../../src/config/logger.ts';

function logAll(level: Level): readonly string[] {
  const lines: string[] = [];
  const logger = new Logger(level, (line) => lines.push(line));

  levels.forEach((name) => {
    logger[name](`a ${name}`, { rank: 1 });
  });

  return lines.map((line) => (JSON.parse(line) as { level: string }).level);
}

test('a logger writes its level and those above', () => {
  expect(levels.map(logAll)).toEqual([
    ['debug', 'info', 'warn', 'error'],
    ['info', 'warn', 'error'],
    ['warn', 'error'],
    ['error'],
  ]);
});

test('a record is one line of JSON, with its time and its fields', () => {
  const lines: string[] = [];

  new Logger('info', (line) => lines.push(line)).info('order\ncreated', { order: 3 });

  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(/^\{"time":"\d{4}-[^"]+Z","level":"info","message":"order\\ncreated","order":3\}\n$/);
});

test('an error is written with its message and its stack', () => {
  const lines: string[] = [];

  new Logger('info', (line) => lines.push(line)).error('failed', { error: new TypeError('no') });

  expect(JSON.parse(String(lines[0]))).toMatchObject({ error: { name: 'TypeError', message: 'no' } });
  expect(lines[0]).toContain('logger.test.ts');
});

test('a logger writes on the standard error by default', () => {
  const written = spyOn(process.stderr, 'write').mockReturnValue(true);

  new Logger('info').info('ready');

  expect(written).toHaveBeenCalledWith(expect.stringContaining('"message":"ready"'));
  written.mockRestore();
});
