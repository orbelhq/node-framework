import { inspect } from 'node:util';
import { expect, spyOn, test } from 'bun:test';

import { type Level, levels, type LogFields, Logger, safeLogger } from '../../src/log/logger.ts';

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

type Entry = readonly [string, LogFields?];

/** What the logger of a project gets of each record that `write` sends to the safe one. */
function sentBy(write: (logger: Logger) => void): readonly Entry[] {
  const entries: Entry[] = [];
  const say = (...entry: Entry): void => {
    entries.push(entry);
  };

  write(safeLogger({ debug: say, info: say, warn: say, error: say }));

  return entries;
}

test('a logger of the project gets each record as it is', () => {
  const error = new TypeError('no such method');
  const entries = sentBy((logger) => {
    levels.forEach((level) => {
      logger[level](level);
    });
    logger.error('failed', { error, order: 3 });
  });

  expect(entries).toEqual([['debug'], ['info'], ['warn'], ['error'], ['failed', { error, order: 3 }]]);
  expect(entries[4]?.[1]?.['error']).toBe(error);
});

test('a logger of the project never gets the value that a database refused', () => {
  const refused = Object.assign(new Error("Duplicate entry 'ada@example.com'"), { errno: 1062, sqlState: '23000' });
  const entries = sentBy((logger) => {
    logger.error('refused', { error: refused });
  });

  expect(entries).toMatchObject([['refused', { error: { errno: 1062, sqlState: '23000' } }]]);
  expect(inspect(entries, { depth: 9 })).not.toContain('ada@example.com');
});

test('a line never holds the value that a database refused, wherever its error is', () => {
  const refused = Object.assign(new Error("Duplicate entry 'ada@example.com'"), { errno: 1062, sqlState: '23000' });
  const lines: string[] = [];

  new Logger('info', (line) => lines.push(line)).error('refused', { error: refused, others: [refused] });
  expect(lines.join('').match(/"sqlState":"23000"/g)).toHaveLength(2);
  expect(lines.join('')).not.toContain('ada@example.com');
});
