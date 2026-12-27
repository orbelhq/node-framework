import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { type Level, levels, Log, type LogSettings } from '../../src/log/logger.ts';
import { TrackedRequest } from '../../src/log/request.ts';
import { type Line, readLine } from './lines.ts';

const service = { name: 'Shop API', environment: 'production', version: '1.4.0', debug: false };
const id = '0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904';

/** The lines that a work writes. */
function linesOf(work: (log: Log) => void, settings: Partial<LogSettings> = {}): readonly Line[] {
  const lines: string[] = [];
  const writeLog = (line: string): number => lines.push(line);

  work(new Log({ ...service, logLevel: 'debug', accessLevel: 'debug', writeLog, ...settings }));

  return lines.map(readLine);
}

function logAll(log: Log): void {
  log.debug('a detail');
  log.info('a fact');
  log.warn('a warning');
  log.error('a failure');
}

afterEach(() => {
  mock.restore();
});

test('the log writes its level and those above', () => {
  const written = (logLevel: Level): readonly string[] => linesOf(logAll, { logLevel }).map(({ level }) => level);

  expect(levels.map(written)).toEqual([
    ['debug', 'info', 'warning', 'error'],
    ['info', 'warning', 'error'],
    ['warning', 'error'],
    ['error'],
  ]);
});

test('a line says which API writes it, and holds the fields of the project', () => {
  const [line] = linesOf((log) => {
    log.info('order paid', { order_id: 42, is_first: true, coupon: null });
  });

  expect(line).toMatchObject({
    ...{ service: 'Shop API', environment: 'production', version: '1.4.0', message: 'order paid' },
    ...{ request_id: null, origin: null, error: null },
    fields: { order_id: 42, is_first: true, coupon: null },
  });
});

test('an error that the project logs has no text, and its origin is unknown', () => {
  const [line] = linesOf((log) => {
    log.error('payment refused', { error: new TypeError('No card for ada@example.com'), provider: 'payments_api' });
  });

  expect(line).toMatchObject({ origin: 'unknown', error: { type: 'TypeError' }, fields: { provider: 'payments_api' } });
  expect(line?.error?.places[0]).toStartWith('tests/log/logger.test.ts:');
  expect(JSON.stringify(line)).not.toContain('ada');
});

test('the lines of a request hold its id and its route, those after a wait included', async () => {
  const lines: string[] = [];
  const settings = { ...service, logLevel: 'info', accessLevel: 'info' } as const;
  const log = new Log({ ...settings, writeLog: (line) => lines.push(line) });
  const request = new TrackedRequest({ id, method: 'GET' });

  request.matched('/v1/orders/{id}');
  await log.during(request, async () => {
    await Promise.resolve();
    log.info('order read');
    log.served(200);
  });
  log.info('serving');

  expect(lines.map(readLine)).toMatchObject([
    { message: 'order read', request_id: id, route: '/v1/orders/{id}', status: null },
    { message: 'request served', request_id: id, route: '/v1/orders/{id}', status: 200 },
    { message: 'serving', request_id: null, route: null },
  ]);
});

test('without another destination, the lines go to the standard error', () => {
  const written = spyOn(process.stderr, 'write').mockReturnValue(true);

  new Log({ ...service, logLevel: 'info', accessLevel: 'info' }).info('ready');

  expect(readLine(String(written.mock.calls[0]?.[0])).message).toBe('ready');
});

test('in debug, a developer reads the text of an error, and another destination gets its line', () => {
  const written = spyOn(process.stderr, 'write').mockReturnValue(true);
  const error = new Error('No card for ada');
  const [line] = linesOf(
    (log) => {
      log.error('failed', { error });
    },
    { debug: true },
  );

  expect(written).not.toHaveBeenCalled();
  expect(line?.error?.type).toBe('Error');

  new Log({ ...service, debug: true, logLevel: 'info', accessLevel: 'info' }).error('failed', { error });

  expect(written).toHaveBeenCalledTimes(1);
  expect(String(written.mock.calls[0]?.[0])).toContain('ERROR failed\n  Error: No card for ada\n    tests/log/');
});

test('a line that nothing collects goes to the standard error, and the work goes on', () => {
  const written = spyOn(process.stderr, 'write').mockReturnValue(true);
  const writeLog = (): never => {
    throw new Error('the disk is full');
  };

  new Log({ ...service, logLevel: 'info', accessLevel: 'info', writeLog }).info('ready');

  expect(readLine(String(written.mock.calls[0]?.[0])).message).toBe('ready');
});

test('the log says where an error that the core caught comes from', () => {
  const log = new Log({ ...service, logLevel: 'info', accessLevel: 'info', writeLog: () => undefined });

  expect(log.originOf({ error: new Error('no'), isCalled: true })).toBe('product');
});
