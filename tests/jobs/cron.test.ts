import { expect, test } from 'bun:test';

import { Cron } from '../../src/jobs/cron.ts';

const paris = 'Europe/Paris';

function text(time: number | undefined): string {
  return new Date(Number(time)).toISOString().slice(0, 16);
}

/** The times that follow this one, in UTC. */
function following(cron: Cron, start: string, count: number): readonly string[] {
  const found = [Date.parse(start)];

  while (found.length <= count) {
    found.push(Number(cron.next(Number(found.at(-1)))));
  }

  return found.slice(1).map(text);
}

const written: readonly (readonly [string, readonly string[]])[] = [
  ['0 3 * * *', ['2027-01-01T03:00', '2027-01-02T03:00']],
  ['05 3 * * *', ['2027-01-01T03:05', '2027-01-02T03:05']],
  ['*/25 * * * *', ['2027-01-01T00:25', '2027-01-01T00:50', '2027-01-01T01:00']],
  ['10-30/10 5,4 * * *', ['2027-01-01T04:10', '2027-01-01T04:20', '2027-01-01T04:30', '2027-01-01T05:10']],
  ['0 0 1-2,31 3 *', ['2027-03-01T00:00', '2027-03-02T00:00', '2027-03-31T00:00', '2028-03-01T00:00']],
  ['0 0 * * 0', ['2027-01-03T00:00', '2027-01-10T00:00']],
];

test.each(written)('%s comes at its times', (expression, times) => {
  expect(following(new Cron(expression, 'UTC'), '2027-01-01T00:00Z', times.length)).toEqual([...times]);
});

test('one of the two fields of the day is enough, unless one begins with *', () => {
  const start = '2027-01-01T00:00Z';

  expect(following(new Cron('0 0 5 * 1', 'UTC'), start, 3)).toEqual([
    '2027-01-04T00:00',
    '2027-01-05T00:00',
    '2027-01-11T00:00',
  ]);
  expect(following(new Cron('0 0 */5 * 1', 'UTC'), start, 2)).toEqual(['2027-01-11T00:00', '2027-02-01T00:00']);
  expect(following(new Cron('0 0 5 * */6', 'UTC'), start, 2)).toEqual(['2027-06-05T00:00', '2027-09-05T00:00']);
});

test('a 29 February is found over a century that has none', () => {
  expect(following(new Cron('0 0 29 2 *', 'UTC'), '2096-03-01T00:00Z', 1)).toEqual(['2104-02-29T00:00']);
  expect(following(new Cron('0 0 29 2 */7', 'UTC'), '2088-03-01T00:00Z', 1)).toEqual(['2128-02-29T00:00']);
});

test('the time given is the last one, and not the next', () => {
  const cron = new Cron('0 3 * * *', paris);
  const time = Date.parse('2027-01-05T02:00Z');

  expect([cron.last(time), cron.last(time - 1), cron.next(time - 1), cron.next(time)].map(text)).toEqual([
    '2027-01-05T02:00',
    '2027-01-04T02:00',
    '2027-01-05T02:00',
    '2027-01-06T02:00',
  ]);
});

const changes: readonly (readonly [string, string, readonly [start: string, ...times: string[]]])[] = [
  ['a skipped hour runs once the clocks moved', '0,30 2 * * *', ['2027-03-28T00:00Z', '03-28T01:00', '03-29T00:00']],
  ['nothing runs for a skipped hour of *', '30 * * * *', ['2027-03-28T00:00Z', '03-28T00:30', '03-28T01:30']],
  ['an hour that comes twice runs once', '30 2 * * *', ['2027-10-30T12:00Z', '10-31T00:30', '11-01T01:30']],
  ['an hour of * runs both times', '30 */1 * * *', ['2027-10-31T00:00Z', '10-31T00:30', '10-31T01:30', '10-31T02:30']],
];

test.each(changes)('%s', (_, expression, [start, ...times]) => {
  expect(following(new Cron(expression, paris), start, times.length)).toEqual(times.map((time) => `2027-${time}`));
});

test('the last time follows the clocks as the next one does', () => {
  const zones = [paris, 'America/New_York', 'Australia/Lord_Howe', 'Africa/Cairo'];
  const crons = ['30 2 * * *', '*/45 * * * *', '15 0 1,15 * 1'].flatMap((cron) =>
    zones.map((zone) => new Cron(cron, zone)),
  );
  const starts = Array.from({ length: 50 }, (_, index) => Date.UTC(2027, 0, 1) + index * 631_234_567);
  const pairs = crons.flatMap((cron) => starts.map((start) => [cron, Number(cron.next(start))] as const));

  expect(pairs.filter(([cron, next]) => cron.last(next) !== next)).toEqual([]);
  expect(pairs.filter(([cron, next]) => cron.next(Number(cron.last(next - 1))) !== next)).toEqual([]);
});

test.each(['', '* * * *', '* * * * * *', '*  * * * *', ' * * * * *', '* * * * * ', '@daily'])(
  '%j is not five fields',
  (expression) => {
    expect(() => new Cron(expression, 'UTC')).toThrow('is not five fields');
  },
);

test('an expression has 200 characters at most', () => {
  const minutes = '0,'.repeat(95);

  expect(() => new Cron(`${minutes}10 * * * *`, 'UTC')).not.toThrow();
  expect(() => new Cron(`${minutes}100 * * * *`, 'UTC')).toThrow('200 characters at most');
});

test.each([
  ['minute', '60 * * * *'],
  ['minute', '5/15 * * * *'],
  ['minute', '*/0 * * * *'],
  ['minute', '*/00 * * * *'],
  ['minute', '1, * * * *'],
  ['minute', '-1 * * * *'],
  ['minute', '1\n * * * *'],
  ['hour', '*  * * *'],
  ['hour', '0 24 * * *'],
  ['hour', '0 5-1 * * *'],
  ['day of the month', '0 0 0 * *'],
  ['month', '0 0 1 JAN *'],
  ['month', '0 0 1 13 *'],
  ['day of the week', '0 0 * * 7'],
  ['day of the week', '0 0 * * MON'],
])('a wrong %s is refused: %j', (name, expression) => {
  expect(() => new Cron(expression, 'UTC')).toThrow(`The ${name} of a cron is *, or values from`);
});

test('an expression that never comes is refused', () => {
  expect(() => new Cron('0 0 30 2 *', 'UTC')).toThrow('The cron "0 0 30 2 *" never comes in the time zone UTC.');
  // In Chile, midnight does not exist on the Sunday when the clocks change.
  expect(() => new Cron('0 */24 2-8 9 */7', 'America/Santiago')).toThrow('never comes');
});

test.each(['', '+02:00', 'Z', 'Mars/Olympus', '2027-01-01T00:00[Europe/Paris]'])('%j is no time zone', (zone) => {
  expect(() => new Cron('0 3 * * *', zone)).toThrow(`The time zone ${JSON.stringify(zone)} is unknown`);
});
